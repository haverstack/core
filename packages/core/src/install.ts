/**
 * App installs
 * -------------------------------------------------------
 * An app the owner does not run ships a manifest — the types it defines
 * and the type-level grants it asks for — and the owner applies it with
 * `Stack.planInstall()` then `Stack.installApp()`. What the stack keeps is
 * not the manifest but the owner's approval of it: an `_install` Record,
 * one per `appId`, linked by association to the `_app` cards it was
 * installed for and the `_grant` Records it produced. Its version history
 * is the upgrade log, and soft-deleting it is uninstalling.
 *
 * An install claims the families it defines, one install per family. That
 * claim is what lets a contained app commit migrations within its own
 * families, and out of them into a version the owner approved, without
 * the owner running its code — see ScopedStack.commitMigration().
 *
 * This module holds the parts that read an install as data: the write-time
 * shape rules, the family claim, and the plan diff. The verbs that write
 * are in stack/install-app.ts. See docs/spec/apps.md.
 */

import { baseIdOf, hashSchema, parseTypeId } from './schema.js';
import { sha256Hex } from './hash.js';
import { sameActions, validateGrant } from './grants.js';
import { SYSTEM_TYPES } from './types/index.js';
import type {
  AppId,
  AuthorityAssociation,
  BaseId,
  DeepReadonly,
  EntityId,
  GrantContent,
  InstallContent,
  InstallMigration,
  InstallRequest,
  RecordId,
  RelationshipAssociation,
  StackRecord,
  TypeId,
} from './types/index.js';
import type { DefineTypeOptions } from './stack/client.js';
import type { ValidationError } from './validate.js';

/** What an app ships: the types it defines, and the grants and migrations it asks for. */
export type AppManifest = {
  appId: AppId;
  name: string;
  version?: string;
  types: DefineTypeOptions[];
  requests: InstallRequest[];
  migratesInto?: InstallMigration[];
};

/** A request on a family this install does not define, and who owns that family. */
export type ForeignRequest = InstallRequest & {
  /**
   * The app whose namespace the family is in, whether or not it is
   * installed; `'commons'` or `'system'` for families no app owns; null
   * for a family with no namespace.
   */
  owner: AppId | 'commons' | 'system' | null;
};

/**
 * A manifest type whose definition would write: one not yet defined, or
 * defined with a different schema or name. Commons types included, since
 * defining one claims nothing but still fixes its shape for every app.
 */
export type TypeChange = {
  id: TypeId;
  change: 'new' | 'schema' | 'name';
};

/**
 * What applying a manifest would change, for the owner to approve.
 * `installApp()` applies the manifest only while planning it still
 * produces this plan's `fingerprint`. See docs/spec/apps.md § Plan, then apply.
 */
export type InstallPlan = {
  manifest: AppManifest;
  /** The key being installed. */
  did: EntityId;
  /** The install as it stood when planned — null for a first install. */
  existing: (StackRecord & { content: InstallContent }) | null;
  /** Families this install would claim that it does not claim yet. */
  newFamilies: BaseId[];
  /** Type versions not yet in the install's `defines`. */
  newVersions: TypeId[];
  requestsAdded: InstallRequest[];
  requestsRemoved: InstallRequest[];
  /** Moves out of the app's own families the install doesn't allow yet. */
  migrationsAdded: InstallMigration[];
  migrationsRemoved: InstallMigration[];
  /** Requests on families the manifest does not define — the ones an approval most needs to show. */
  foreignRequests: ForeignRequest[];
  /** Every manifest type `installApp()` would define or redefine. */
  typeChanges: TypeChange[];
  /**
   * Whether `did` would gain access: not yet linked to this install, or
   * linked through an `_app` card that is soft-deleted, which installApp()
   * undeletes. See docs/spec/apps.md § Plan, then apply.
   */
  newKey: boolean;
  /**
   * The keys already linked to the install. Each holds `requests`, so a
   * plan that changes them changes every one — and a new key joins them
   * as the same app. See docs/spec/apps.md § Plan, then apply.
   */
  linkedKeys: EntityId[];
  /**
   * Names this plan, for `installApp()` to apply the manifest only while
   * planning it still produces this plan. See planFingerprint() and
   * docs/spec/apps.md § Plan, then apply.
   */
  fingerprint: string;
};

/**
 * What asking for an install answers: `pending` until the owner approves
 * this manifest for this key, `installed` with the `_install` record once
 * applying it would change nothing. See docs/spec/wire-format.md § Installs.
 */
export type InstallRequestResult =
  | { status: 'pending' }
  | { status: 'installed'; install: StackRecord & { content: InstallContent } };

/**
 * What `installApp()` applies a manifest under: the key it is for, and the
 * `fingerprint` of the plan the owner approved. Named on every apply, so an
 * approval made in one request is checked in another exactly as one made
 * in the same call is. See docs/spec/apps.md § Plan, then apply.
 */
export type InstallAppOptions = {
  did: EntityId;
  fingerprint: string;
};

/** Relationship label from an install to an `_app` card it was installed for. */
export const INSTALL_APP_LABEL = 'install.app';
/** Relationship label from an install to a `_grant` it produced. */
export const INSTALL_GRANT_LABEL = 'install.grant';

export const installAppLink = (recordId: RecordId): RelationshipAssociation => ({
  kind: 'relationship',
  label: INSTALL_APP_LABEL,
  target: { kind: 'record', recordId },
});

export const installGrantLink = (recordId: RecordId): RelationshipAssociation => ({
  kind: 'relationship',
  label: INSTALL_GRANT_LABEL,
  target: { kind: 'record', recordId },
});

/** Record-level `read` on an install for one of its keys. */
export const installReader = (entityId: EntityId): AuthorityAssociation => ({
  kind: 'permission',
  label: 'read',
  grantee: { kind: 'entity', entityId },
});

/** Record ids an install links to under `label`. */
export function linkedIds(record: StackRecord, label: string): RecordId[] {
  const ids: RecordId[] = [];
  for (const a of record.associations ?? []) {
    if (a.kind === 'relationship' && a.label === label && a.target.kind === 'record') {
      ids.push(a.target.recordId);
    }
  }
  return ids;
}

const SYSTEM_FAMILIES: ReadonlySet<string> = new Set(Object.values(SYSTEM_TYPES));

const isSystemFamily = (baseId: BaseId): boolean => SYSTEM_FAMILIES.has(baseId);

/** The Schema Commons namespace: families no app owns. See docs/commons/README.md. */
const COMMONS_NAMESPACE = 'org.haverstack';

/** The part of a family before its `/` — `com.example.notes` for `com.example.notes/note`. */
export const namespaceOf = (baseId: BaseId): string | null => {
  const slash = baseId.indexOf('/');
  return slash > 0 ? baseId.slice(0, slash) : null;
};

/**
 * How a family stands toward the app `appId`: its own (the family's
 * namespace is the `appId`), a commons or system family nobody owns, or
 * another app's. Only an app's own families can be claimed, so which app
 * owns a family never depends on which was installed first.
 * See docs/spec/apps.md § Who owns a family.
 */
export function familyStanding(
  baseId: BaseId,
  appId: AppId,
): 'own' | 'commons' | 'system' | 'foreign' {
  if (isSystemFamily(baseId)) return 'system';
  const namespace = namespaceOf(baseId);
  if (namespace === COMMONS_NAMESPACE) return 'commons';
  return namespace === appId ? 'own' : 'foreign';
}

/**
 * The families an install claims, read as data: entries that are not
 * well-formed TypeIds claim nothing.
 */
export function claimedFamilies(content: unknown): Set<BaseId> {
  const defines = (content as { defines?: unknown } | null)?.defines;
  const families = new Set<BaseId>();
  if (!Array.isArray(defines)) return families;
  for (const id of defines) {
    if (typeof id !== 'string') continue;
    const parsed = parseTypeId(id);
    if (parsed) families.add(parsed.baseId);
  }
  return families;
}

/**
 * A list of install requests as every write of one holds it — a manifest's
 * and an `_install`'s alike: each a grant validateGrant() accepts, and each
 * family requested once, as a type is listed once.
 */
export function validateRequests(
  requests: DeepReadonly<unknown[]>,
  path: string,
): ValidationError[] {
  const errors: ValidationError[] = [];
  const families = new Set<unknown>();
  requests.forEach((r, i) => {
    const req = r as Partial<Record<keyof InstallRequest, unknown>> | null;
    const at = `${path}[${i}].`;
    errors.push(...validateGrant(req?.baseId, Array.isArray(req?.actions) ? req.actions : [], at));
    if (families.has(req?.baseId)) {
      errors.push({
        path: `${at}baseId`,
        message: `"${String(req?.baseId)}" is requested more than once`,
      });
    }
    families.add(req?.baseId);
  });
  return errors;
}

/**
 * A `migratesInto` list as every write of one holds it: each entry from a
 * family in `claimed` that is the app's own, to a version of one that is
 * neither the app's nor the system's, and each pair listed once.
 * See docs/spec/apps.md § Migrating into a family the app doesn't own.
 */
export function validateMigratesInto(
  entries: DeepReadonly<unknown[]>,
  appId: AppId,
  claimed: ReadonlySet<BaseId>,
): ValidationError[] {
  const errors: ValidationError[] = [];
  const seen = new Set<string>();
  entries.forEach((entry, i) => {
    const { from, to } = (entry ?? {}) as Partial<Record<keyof InstallMigration, unknown>>;
    const at = `migratesInto[${i}]`;
    if (typeof from !== 'string' || !claimed.has(from) || familyStanding(from, appId) !== 'own') {
      errors.push({
        path: `${at}.from`,
        message: `Expected a family the app defines, not "${String(from)}"`,
      });
    }
    const target = typeof to === 'string' ? parseTypeId(to) : null;
    if (!target) {
      errors.push({ path: `${at}.to`, message: 'Expected a versioned TypeId' });
      return;
    }
    const standing = familyStanding(target.baseId, appId);
    if (standing === 'system') {
      errors.push({
        path: `${at}.to`,
        message: `"${target.baseId}" is a system type; no app can migrate into it`,
      });
    } else if (standing === 'own') {
      errors.push({
        path: `${at}.to`,
        message: `"${target.baseId}" is the app's own; defining a version is what allows migrating to it`,
      });
    }
    const pair = migrationKey({ from: String(from), to: String(to) });
    if (seen.has(pair)) {
      errors.push({ path: at, message: `"${String(from)}" into "${String(to)}" is listed twice` });
    }
    seen.add(pair);
  });
  return errors;
}

/** One string per move, for comparing and ordering them. */
const migrationKey = (m: InstallMigration): string => `${m.from} ${m.to}`;

/** Whether two entries name the same source family and the same target version. */
export const sameMigration = (a: InstallMigration, b: InstallMigration): boolean =>
  migrationKey(a) === migrationKey(b);

/**
 * An `_install`'s `defines`, `requests` and `migratesInto`, asked of its
 * content on every write. A schema can say each is a list; only this can
 * say what the entries must name. See docs/spec/apps.md § The `_install` record.
 */
export function validateInstall(typeId: TypeId, content: unknown): ValidationError[] {
  if (baseIdOf(typeId) !== SYSTEM_TYPES.INSTALL) return [];
  const c = content as Partial<Record<keyof InstallContent, unknown>> | null;
  const errors: ValidationError[] = [];
  if (Array.isArray(c?.defines)) {
    const defines: unknown[] = c.defines;
    defines.forEach((id, i) => {
      const parsed = typeof id === 'string' ? parseTypeId(id) : null;
      if (!parsed) {
        errors.push({ path: `defines[${i}]`, message: 'Expected a versioned TypeId' });
      } else if (defines.indexOf(id) !== i) {
        errors.push({ path: `defines[${i}]`, message: `"${id}" is listed more than once` });
      } else if (typeof c?.appId === 'string' && familyStanding(parsed.baseId, c.appId) !== 'own') {
        errors.push({
          path: `defines[${i}]`,
          message: `"${parsed.baseId}" is outside the namespace "${c.appId}"; an install claims only its own families`,
        });
      }
    });
  }
  if (Array.isArray(c?.requests)) errors.push(...validateRequests(c.requests, 'requests'));
  if (Array.isArray(c?.migratesInto) && typeof c.appId === 'string') {
    errors.push(...validateMigratesInto(c.migratesInto, c.appId, claimedFamilies(c)));
  }
  return errors;
}

/** The manifest's types in its own namespace — the versions an install of it defines. */
export function ownTypeIds(manifest: AppManifest): TypeId[] {
  const ids = manifest.types
    .map((t) => t.id)
    .filter((id) => familyStanding(baseIdOf(id), manifest.appId) === 'own');
  return [...new Set(ids)];
}

/** Whether two requests ask for the same family and exactly the same actions. */
export function sameRequest(a: InstallRequest, b: InstallRequest): boolean {
  return a.baseId === b.baseId && sameActions(a.actions, b.actions);
}

/** Whether a stored grant is exactly `request`, made out to `did`. */
export function grantIsRequest(
  grant: GrantContent,
  request: InstallRequest,
  did: EntityId,
): boolean {
  if (grant.grantee?.kind !== 'entity' || grant.grantee.entityId !== did) return false;
  if (!Array.isArray(grant.actions)) return false;
  return sameRequest({ baseId: grant.baseId, actions: grant.actions }, request);
}

/**
 * Whether applying `plan` would change nothing: the install is live, this
 * key is linked to it, the manifest adds and removes nothing, and its
 * `name` and `version` are the ones the install holds. A server
 * answers such a request as already installed rather than queuing it.
 * See docs/spec/wire-format.md § Installs.
 */
export function isPlanEmpty(plan: DeepReadonly<InstallPlan>): boolean {
  return (
    plan.existing !== null &&
    !plan.existing.deletedAt &&
    !plan.newKey &&
    plan.manifest.name === plan.existing.content.name &&
    (plan.manifest.version ?? null) === (plan.existing.content.version ?? null) &&
    plan.newFamilies.length === 0 &&
    plan.newVersions.length === 0 &&
    plan.typeChanges.length === 0 &&
    plan.requestsAdded.length === 0 &&
    plan.requestsRemoved.length === 0 &&
    plan.migrationsAdded.length === 0 &&
    plan.migrationsRemoved.length === 0
  );
}

/**
 * The fingerprint of a plan: a SHA-256 over the plan the owner sees, in
 * canonical form, as a schemaHash names a schema — a type by its id, name,
 * lineage and schemaHash, every list as a set, keys in one fixed order.
 * See docs/spec/apps.md § Plan, then apply.
 */
export async function planFingerprint(plan: Omit<InstallPlan, 'fingerprint'>): Promise<string> {
  const { manifest, existing } = plan;
  const types = await Promise.all(
    manifest.types.map(async (t) => ({
      id: t.id,
      name: t.name,
      migratesFrom: t.migratesFrom ?? null,
      schemaHash: await hashSchema(t.schema),
    })),
  );
  const request = (r: InstallRequest) => ({ baseId: r.baseId, actions: [...r.actions].sort() });
  const migrations = (list: InstallMigration[]) =>
    byKey(
      list.map((m) => ({ from: m.from, to: m.to })),
      migrationKey,
    );
  return sha256Hex(
    JSON.stringify({
      appId: manifest.appId,
      name: manifest.name,
      version: manifest.version ?? null,
      types: byKey(types, (t) => t.id),
      requests: byKey(manifest.requests.map(request), (r) => r.baseId),
      migratesInto: migrations(manifest.migratesInto ?? []),
      did: plan.did,
      existing: existing && {
        name: existing.content.name,
        version: existing.content.version ?? null,
        deleted: existing.deletedAt !== undefined,
      },
      newFamilies: [...plan.newFamilies].sort(),
      newVersions: [...plan.newVersions].sort(),
      requestsAdded: byKey(plan.requestsAdded.map(request), (r) => r.baseId),
      requestsRemoved: byKey(plan.requestsRemoved.map(request), (r) => r.baseId),
      migrationsAdded: migrations(plan.migrationsAdded),
      migrationsRemoved: migrations(plan.migrationsRemoved),
      // Follows from the manifest, but hashed because the owner is shown it.
      foreignRequests: byKey(
        plan.foreignRequests.map((r) => ({ ...request(r), owner: r.owner })),
        (r) => r.baseId,
      ),
      typeChanges: byKey(
        plan.typeChanges.map((c) => ({ id: c.id, change: c.change })),
        (c) => c.id,
      ),
      newKey: plan.newKey,
      linkedKeys: [...plan.linkedKeys].sort(),
    }),
  );
}

/** A list read as a set, ordered by a key unique to each member. */
const byKey = <T>(items: T[], key: (item: T) => string): T[] =>
  [...items].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
