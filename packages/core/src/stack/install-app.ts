/**
 * App install verbs
 * -------------------------------------------------------
 * Planning, applying and withdrawing an app's install over an unscoped
 * Stack: the bodies of Stack.planInstall(), installApp() and
 * uninstallApp(), whose doc comments describe the contract. Written
 * against Stack's public API alone, so every write here passes the same
 * checks any other caller's would. See docs/spec/apps.md.
 */

import {
  ARGUMENTS_INVALID,
  StackConflictError,
  StackNotFoundError,
  StackSchemaDriftError,
  StackValidationError,
} from '../errors.js';
import {
  INSTALL_APP_LABEL,
  INSTALL_GRANT_LABEL,
  claimedFamilies,
  familyStanding,
  grantIsRequest,
  installAppLink,
  installGrantLink,
  installReader,
  linkedIds,
  namespaceOf,
  ownTypeIds,
  planFingerprint,
  sameMigration,
  sameRequest,
  validateMigratesInto,
  validateRequests,
} from '../install.js';
import { copy } from '../copy.js';
import { baseIdOf, diffSchemas, hashSchema, parseTypeId } from '../schema.js';
import { findAppCardByDid, loadInstallRecords, queryAllPages } from './reads.js';
import { EVERY_RECORD, SYSTEM_TYPES } from '../types/index.js';
import {
  validateSchemaFieldNames,
  validateSchemaReservedNames,
  validateSchemaShape,
} from '../validate.js';
import type {
  AppManifest,
  ForeignRequest,
  InstallAppOptions,
  InstallPlan,
  TypeChange,
} from '../install.js';
import type {
  AppContent,
  AppId,
  AssociationEdit,
  AuthorityAssociation,
  BaseId,
  DeepReadonly,
  EntityId,
  GrantContent,
  InstallContent,
  InstallRequest,
  StackRecord,
  TypeId,
} from '../types/index.js';
import type { ValidationError } from '../validate.js';
import type { Stack } from './stack.js';

export async function planInstall(
  stack: Stack,
  submitted: DeepReadonly<AppManifest>,
  opts: { did: EntityId },
): Promise<InstallPlan> {
  const { did } = opts;
  // The plan's own copy: an approval re-plans and checks the fingerprint,
  // so changing either copy afterwards cannot change what is applied.
  const manifest = copy(submitted);
  const installs = await loadInstallRecords(stack);
  const existing = installs.find((r) => r.content.appId === manifest.appId) ?? null;
  checkManifest(manifest, did, existing?.content.defines ?? []);
  const ownVersions = ownTypeIds(manifest);
  const ownFamilies = new Set(ownVersions.map(baseIdOf));

  const card = await findAppCardByDid(stack, did);
  if (card && (card.content as AppContent).appId !== manifest.appId) {
    throw new StackConflictError(
      `${did} is registered to "${(card.content as AppContent).appId}", not "${manifest.appId}"`,
    );
  }

  const claimed = existing ? claimedFamilies(existing.content) : new Set<BaseId>();
  const defined = new Set(existing?.content.defines ?? []);
  const prior = existing?.content.requests ?? [];
  const migratesInto = manifest.migratesInto ?? [];
  const priorMigrations = existing?.content.migratesInto ?? [];
  const foreignRequests: ForeignRequest[] = [];
  for (const r of manifest.requests) {
    const standing = familyStanding(r.baseId, manifest.appId);
    if (standing === 'own') continue;
    const owner =
      standing === 'foreign'
        ? namespaceOf(r.baseId)
        : standing === 'commons'
          ? 'commons'
          : 'system';
    foreignRequests.push({ ...r, owner });
  }

  const typeChanges: TypeChange[] = [];
  for (const t of manifest.types) {
    const current = await stack.getType(t.id);
    if (!current) typeChanges.push({ id: t.id, change: 'new' });
    else if (current.schemaHash !== (await hashSchema(t.schema))) {
      // Refused here, not left to defineType(): installApp() defines types one
      // by one, so a drift found there leaves the earlier ones written.
      const violations = diffSchemas(current.schema, t.schema);
      if (violations.length > 0) throw new StackSchemaDriftError(t.id, violations);
      typeChanges.push({ id: t.id, change: 'schema' });
    } else if (current.name !== t.name) typeChanges.push({ id: t.id, change: 'name' });
  }

  const linkedKeys: EntityId[] = [];
  for (const id of existing ? linkedIds(existing, INSTALL_APP_LABEL) : []) {
    const key = ((await stack.get(id))?.content as AppContent | undefined)?.did;
    if (typeof key === 'string') linkedKeys.push(key);
  }

  const plan = {
    manifest,
    did,
    existing,
    newFamilies: [...ownFamilies].filter((f) => !claimed.has(f)),
    newVersions: ownVersions.filter((id) => !defined.has(id)),
    requestsAdded: manifest.requests.filter((r) => !prior.some((p) => sameRequest(p, r))),
    requestsRemoved: prior.filter((p) => !manifest.requests.some((r) => sameRequest(p, r))),
    migrationsAdded: migratesInto.filter((m) => !priorMigrations.some((p) => sameMigration(p, m))),
    migrationsRemoved: priorMigrations.filter(
      (p) => !migratesInto.some((m) => sameMigration(p, m)),
    ),
    foreignRequests,
    typeChanges,
    newKey:
      !existing ||
      !card ||
      card.deletedAt !== undefined ||
      !linkedIds(existing, INSTALL_APP_LABEL).includes(card.id),
    linkedKeys,
  };
  const fingerprint = await planFingerprint(plan);
  return { ...plan, fingerprint };
}

export async function installApp(
  stack: Stack,
  submitted: DeepReadonly<AppManifest>,
  opts: InstallAppOptions,
): Promise<StackRecord & { content: InstallContent }> {
  const fresh = await planInstall(stack, submitted, { did: opts.did });
  if (fresh.fingerprint !== opts.fingerprint) {
    throw new StackConflictError(
      `The install of "${fresh.manifest.appId}" no longer matches the approved plan; plan it again`,
    );
  }
  const { manifest, did, existing } = fresh;

  for (const type of manifest.types) await stack.defineType(type);
  const card = await ensureAppCard(stack, manifest, did);

  const defines = [...new Set([...(existing?.content.defines ?? []), ...ownTypeIds(manifest)])];
  const requests: InstallRequest[] = manifest.requests.map((r) => ({
    baseId: r.baseId,
    actions: [...r.actions],
  }));
  // Stored only when there is one, so an empty list and none are one manifest.
  const migratesInto = manifest.migratesInto?.length ? manifest.migratesInto : undefined;

  let install: StackRecord;
  if (!existing) {
    install = await stack.create<InstallContent>(
      `${SYSTEM_TYPES.INSTALL}@1`,
      {
        appId: manifest.appId,
        name: manifest.name,
        ...(manifest.version !== undefined && { version: manifest.version }),
        defines,
        requests,
        ...(migratesInto && { migratesInto }),
      },
      { associations: [installAppLink(card.id)] },
    );
  } else {
    const current = existing.deletedAt ? await stack.undelete(existing.id) : existing;
    install = await stack.patchContent(
      existing.id,
      {
        name: manifest.name,
        version: manifest.version ?? null,
        defines,
        requests,
        migratesInto: migratesInto ?? null,
      },
      { ifVersion: current.version },
    );
    if (!linkedIds(install, INSTALL_APP_LABEL).includes(card.id)) {
      install = await stack.editAssociations(install.id, [
        { op: 'add', association: installAppLink(card.id) },
      ]);
    }
  }
  return (await reconcileInstallGrants(stack, install)) as StackRecord & {
    content: InstallContent;
  };
}

export async function uninstallApp(
  stack: Stack,
  appId: AppId,
): Promise<StackRecord & { content: InstallContent }> {
  const install = (await loadInstallRecords(stack)).find(
    (r) => r.content.appId === appId && !r.deletedAt,
  );
  if (!install) throw new StackNotFoundError(`No install for "${appId}"`);
  const edits: AssociationEdit[] = [];
  for (const id of linkedIds(install, INSTALL_GRANT_LABEL)) {
    if (await stack.get(id)) await stack.delete(id);
    edits.push({ op: 'remove', association: installGrantLink(id) });
  }
  if (edits.length > 0) await stack.editAssociations(install.id, edits);
  const { record } = await stack.delete(install.id);
  return record as StackRecord & { content: InstallContent };
}

/**
 * A manifest's own shape, every request held to grantType()'s rules, and
 * every migration to the families the install would claim: the manifest's,
 * and those in `defined`, the versions already approved.
 */
function checkManifest(manifest: AppManifest, did: EntityId, defined: TypeId[]): void {
  const errors: ValidationError[] = [];
  if (typeof did !== 'string' || !did.startsWith('did:')) {
    errors.push({ path: 'did', message: 'Expected a DID' });
  }
  if (typeof manifest.appId !== 'string' || manifest.appId === '') {
    errors.push({ path: 'appId', message: 'Expected a non-empty appId' });
  }
  if (typeof manifest.name !== 'string' || manifest.name === '') {
    errors.push({ path: 'name', message: 'Expected a non-empty name' });
  }
  const seen = new Set<string>();
  manifest.types.forEach((t, i) => {
    if (seen.has(t.id)) {
      errors.push({ path: `types[${i}].id`, message: `"${t.id}" is listed more than once` });
    }
    seen.add(t.id);
    const schemaPath = `types[${i}].schema`;
    const shapeErrors = validateSchemaShape(t.schema, schemaPath);
    errors.push(...shapeErrors);
    if (shapeErrors.length === 0) {
      const schema = t.schema;
      for (const e of validateSchemaReservedNames(schema)) {
        errors.push({ ...e, path: `${schemaPath}.${e.path}` });
      }
      validateSchemaFieldNames(schema, schemaPath, errors);
    }
    const parsed = parseTypeId(t.id);
    if (!parsed) {
      errors.push({ path: `types[${i}].id`, message: 'Expected a versioned TypeId' });
    } else {
      const standing = familyStanding(parsed.baseId, manifest.appId);
      if (standing === 'system' || standing === 'foreign') {
        errors.push({
          path: `types[${i}].id`,
          message:
            standing === 'system'
              ? `"${parsed.baseId}" is a system type; no app can define it`
              : `"${parsed.baseId}" is outside the namespace "${manifest.appId}"; request access to it instead of defining it`,
        });
      }
    }
  });
  errors.push(...validateRequests(manifest.requests, 'requests'));
  const claimed = claimedFamilies({ defines: [...defined, ...manifest.types.map((t) => t.id)] });
  errors.push(...validateMigratesInto(manifest.migratesInto ?? [], manifest.appId, claimed));
  if (errors.length > 0) throw new StackValidationError(errors, ARGUMENTS_INVALID);
}

/** The key's `_app` card, created or undeleted as needed. */
async function ensureAppCard(
  stack: Stack,
  manifest: AppManifest,
  did: EntityId,
): Promise<StackRecord> {
  const card = await findAppCardByDid(stack, did);
  if (!card) {
    return stack.create<AppContent>(`${SYSTEM_TYPES.APP}@1`, {
      appId: manifest.appId,
      name: manifest.name,
      ...(manifest.version !== undefined && { version: manifest.version }),
      did,
    });
  }
  return card.deletedAt ? stack.undelete(card.id) : card;
}

/**
 * Make the grants linked to `install` exactly its `requests`, once per
 * live linked key: withdraw any that no longer match, write any missing,
 * and drop links to grants that are gone.
 */
async function reconcileInstallGrants(stack: Stack, install: StackRecord): Promise<StackRecord> {
  const { requests } = install.content as InstallContent;
  const dids: EntityId[] = [];
  for (const id of linkedIds(install, INSTALL_APP_LABEL)) {
    const did = ((await stack.get(id))?.content as AppContent | undefined)?.did;
    if (typeof did === 'string') dids.push(did);
  }

  const edits: AssociationEdit[] = [];
  const held: GrantContent[] = [];
  for (const id of linkedIds(install, INSTALL_GRANT_LABEL)) {
    const grant = await stack.get(id);
    const content = grant?.content as GrantContent | undefined;
    const wanted =
      content !== undefined &&
      baseIdOf(grant!.typeId) === SYSTEM_TYPES.GRANT &&
      dids.some((did) => requests.some((r) => grantIsRequest(content, r, did)));
    if (wanted) {
      held.push(content);
      continue;
    }
    if (grant) await stack.delete(id);
    edits.push({ op: 'remove', association: installGrantLink(id) });
  }

  for (const did of dids) {
    for (const r of requests) {
      if (held.some((g) => grantIsRequest(g, r, did))) continue;
      const grant = await stack.grantType(r.baseId, {
        actions: r.actions,
        grantee: { kind: 'entity', entityId: did },
      });
      held.push(grant.content);
      edits.push({ op: 'add', association: installGrantLink(grant.id) });
    }
  }
  let result = edits.length > 0 ? await stack.editAssociations(install.id, edits) : install;

  // Each linked key may read its own install, which is how an app learns
  // what was approved; a key of this app no longer linked may not.
  // See docs/spec/apps.md § Over the wire.
  const appKeys = new Set(
    (
      await queryAllPages((q) => stack.query(q), {
        filter: { baseId: SYSTEM_TYPES.APP, ...EVERY_RECORD },
      })
    )
      .map((r) => r.content as AppContent)
      .filter((c) => c.appId === (install.content as InstallContent).appId)
      .map((c) => c.did),
  );
  const readerOf = (p: AuthorityAssociation): EntityId | null =>
    p.kind === 'permission' && p.label === 'read' && p.grantee.kind === 'entity'
      ? p.grantee.entityId
      : null;
  const current = (result.permissions ?? []).map(readerOf);
  const access: AssociationEdit[] = [
    ...dids
      .filter((did) => !current.includes(did))
      .map((entityId) => ({ op: 'add' as const, association: installReader(entityId) })),
    ...current
      .filter((did): did is EntityId => did !== null && appKeys.has(did) && !dids.includes(did))
      .map((entityId) => ({ op: 'remove' as const, association: installReader(entityId) })),
  ];
  if (access.length > 0) result = await stack.editAccess(install.id, access);
  return result;
}
