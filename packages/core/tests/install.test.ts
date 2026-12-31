import { describe, test, expect, beforeEach } from 'vitest';
import { Stack } from '../src/stack/stack.js';
import {
  StackConflictError,
  StackNotFoundError,
  StackPermissionError,
  StackSchemaDriftError,
  StackValidationError,
} from '../src/errors.js';
import { MemoryAdapter } from '../src/testing.js';
import { isPlanEmpty } from '../src/install.js';
import { migration, typeHandle } from '../src/type-handle.js';
import type { AppManifest, InstallPlan } from '../src/install.js';
import type { AppContent, GrantContent, InstallContent, StackRecord } from '../src/types/index.js';

const OWNER = 'did:key:owner';
const APP_DID = 'did:key:notes-app';
const OTHER_DID = 'did:key:other-app';
const PERSON = 'did:key:person';

const NOTE_1 = 'com.example.notes/note@1';
const NOTE_2 = 'com.example.notes/note@2';
const TAG_1 = 'com.example.tags/tag@1';
const COMMONS_NOTE = 'org.haverstack/note@1';

const NOTE_1_TYPE = typeHandle({ id: NOTE_1, name: 'Note', schema: { text: { kind: 'text' } } });

const manifest = (overrides: Partial<AppManifest> = {}): AppManifest => ({
  appId: 'com.example.notes',
  name: 'Notes',
  version: '1.0.0',
  types: [NOTE_1_TYPE],
  requests: [{ baseId: 'com.example.notes/note', actions: ['create', 'read-any'] }],
  ...overrides,
});

const NOTE_2_TYPE = typeHandle({
  id: NOTE_2,
  name: 'Note',
  schema: { text: { kind: 'text' }, pinned: { kind: 'boolean' } },
  migratesFrom: NOTE_1_TYPE,
});

const MIGRATING = [
  { baseId: 'com.example.notes/note', actions: ['read-any', 'update-any'] },
] as AppManifest['requests'];

let stack: Stack;

/** Applies `plan` as an owner approving exactly it would. */
function apply(plan: InstallPlan) {
  return stack.installApp(plan.manifest, { did: plan.did, fingerprint: plan.fingerprint });
}

async function install(m: AppManifest, did = APP_DID) {
  return apply(await stack.planInstall(m, { did }));
}

async function linkedGrants(record: StackRecord): Promise<GrantContent[]> {
  const out: GrantContent[] = [];
  for (const a of record.associations ?? []) {
    if (a.kind !== 'relationship' || a.label !== 'install.grant' || a.target.kind !== 'record') {
      continue;
    }
    const grant = await stack.get(a.target.recordId);
    if (grant) out.push(grant.content as GrantContent);
  }
  return out;
}

beforeEach(async () => {
  stack = await Stack.open(await MemoryAdapter.open({ ownerEntityId: OWNER }));
});

describe('installApp()', () => {
  test('defines the types, registers the key and grants exactly the requests', async () => {
    const record = await install(manifest());

    expect(await stack.getType(NOTE_1)).not.toBeNull();
    expect(record.typeId).toBe('_install@1');
    expect(record.content).toEqual({
      appId: 'com.example.notes',
      name: 'Notes',
      version: '1.0.0',
      defines: [NOTE_1],
      requests: [{ baseId: 'com.example.notes/note', actions: ['create', 'read-any'] }],
    });

    const card = (await stack.query({ filter: { baseId: '_app' } })).records[0]!;
    expect(card.content).toMatchObject({ appId: 'com.example.notes', did: APP_DID });

    expect(await linkedGrants(record)).toEqual([
      {
        baseId: 'com.example.notes/note',
        actions: ['create', 'read-any'],
        grantee: { kind: 'entity', entityId: APP_DID },
      },
    ]);
    expect(await stack.listTypeGrants()).toHaveLength(1);
  });

  test('re-applying the same manifest changes nothing', async () => {
    const first = await install(manifest());
    const plan = await stack.planInstall(manifest(), { did: APP_DID });
    expect(plan).toMatchObject({
      newFamilies: [],
      newVersions: [],
      requestsAdded: [],
      requestsRemoved: [],
      newKey: false,
    });
    const second = await apply(plan);
    expect(second.id).toBe(first.id);
    expect(await stack.listTypeGrants()).toHaveLength(1);
  });

  test('an upgrade adds approved versions and brings grants to the new requests', async () => {
    const first = await install(manifest());
    const next = manifest({ version: '2.0.0', types: [NOTE_2_TYPE], requests: MIGRATING });
    const plan = await stack.planInstall(next, { did: APP_DID });
    expect(plan.newVersions).toEqual([NOTE_2]);
    expect(plan.newFamilies).toEqual([]);
    expect(plan.requestsAdded).toEqual(MIGRATING);
    expect(plan.requestsRemoved).toEqual(manifest().requests);

    const upgraded = await apply(plan);
    expect(upgraded.content.defines).toEqual([NOTE_1, NOTE_2]);
    expect((await linkedGrants(upgraded)).map((g) => g.actions)).toEqual([
      ['read-any', 'update-any'],
    ]);
    expect(await stack.listTypeGrants()).toHaveLength(1);
    expect((await stack.getVersions(first.id)).length).toBeGreaterThan(0);
  });

  test('a second key gets the same grants, and an upgrade reaches every linked key', async () => {
    await install(manifest());
    const plan = await stack.planInstall(manifest(), { did: OTHER_DID });
    expect(plan.newKey).toBe(true);
    await apply(plan);
    expect(
      (await stack.listTypeGrants()).map(
        (g) => (g.content.grantee as { entityId: string }).entityId,
      ),
    ).toEqual(expect.arrayContaining([APP_DID, OTHER_DID]));

    await install(manifest({ requests: [] }));
    expect(await stack.listTypeGrants()).toHaveLength(0);
  });

  test('refuses a plan the stack has moved on from', async () => {
    const plan = await stack.planInstall(manifest(), { did: APP_DID });
    await install(manifest());
    await expect(apply(plan)).rejects.toThrow(StackConflictError);
  });

  test('a fingerprint changes when the manifest or the key does', async () => {
    const plan = await stack.planInstall(manifest(), { did: APP_DID });
    expect(plan.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    for (const other of [
      await stack.planInstall(manifest({ name: 'Notes+' }), { did: APP_DID }),
      await stack.planInstall(manifest({ version: '2.0.0' }), { did: APP_DID }),
      await stack.planInstall(manifest(), { did: OTHER_DID }),
    ]) {
      expect(other.fingerprint).not.toBe(plan.fingerprint);
    }
  });

  test('a fingerprint names a canonical form, so order is no difference', async () => {
    const BOOK_1 = 'com.example.notes/book@1';
    const base = manifest({
      types: [
        NOTE_1_TYPE,
        {
          id: BOOK_1,
          name: 'Book',
          schema: {
            status: { kind: 'enum', values: ['want', 'read'], required: true },
            title: { kind: 'string' },
          },
        },
      ],
      requests: [
        { baseId: 'com.example.notes/note', actions: ['create', 'read-any'] },
        { baseId: 'com.example.notes/book', actions: ['read-any'] },
      ],
    });
    const { fingerprint } = await stack.planInstall(base, { did: APP_DID });

    const reordered = manifest({
      types: [
        {
          // Keys inside the schema reordered, and enum values with them.
          schema: {
            title: { kind: 'string' },
            status: { required: true, values: ['read', 'want'], kind: 'enum' },
          },
          name: 'Book',
          id: BOOK_1,
        },
        NOTE_1_TYPE,
      ],
      requests: [
        { baseId: 'com.example.notes/book', actions: ['read-any'] },
        { baseId: 'com.example.notes/note', actions: ['read-any', 'create'] },
      ],
    } as Partial<AppManifest>);
    const keysReversed = Object.fromEntries(Object.entries(base).reverse()) as AppManifest;
    for (const m of [reordered, keysReversed]) {
      expect((await stack.planInstall(m, { did: APP_DID })).fingerprint).toBe(fingerprint);
    }
  });

  test('a manifest reports every refusal at once, each at its place in the manifest', async () => {
    const note = 'com.example.notes/note';
    const refused = await stack
      .planInstall(
        manifest({
          requests: [
            { baseId: note, actions: ['update-any'] },
            { baseId: note, actions: ['read-any', 'read-any'] },
          ],
        }),
        { did: APP_DID },
      )
      .catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(StackValidationError);
    expect((refused as StackValidationError).errors.map((e) => e.path).sort()).toEqual([
      'requests[0].actions[0]',
      'requests[1].actions[1]',
      'requests[1].baseId',
    ]);
  });

  test('a manifest naming an action twice is refused, as grantType() refuses it', async () => {
    const refused = await stack
      .planInstall(
        manifest({
          requests: [{ baseId: 'com.example.notes/note', actions: ['read-any', 'read-any'] }],
        }),
        { did: APP_DID },
      )
      .catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(StackValidationError);
    expect((refused as StackValidationError).errors.map((e) => e.path)).toEqual([
      'requests[0].actions[1]',
    ]);
  });

  test('a fingerprint names the plan the owner saw, so an edit it does not show leaves it', async () => {
    await install(manifest());
    const reviewed = await stack.planInstall(manifest({ version: '1.1.0' }), { did: APP_DID });
    // The owner relabels the app's card: their label, which no plan shows.
    const card = (await stack.query({ filter: { baseId: '_app' } })).records[0]!;
    await stack.patchContent(card.id, { name: 'My notes' });
    const record = await stack.installApp(manifest({ version: '1.1.0' }), {
      did: APP_DID,
      fingerprint: reviewed.fingerprint,
    });
    expect(record.content).toMatchObject({ version: '1.1.0' });
  });

  test('a manifest listing a family twice is refused, as one listing a type twice is', async () => {
    const note = 'com.example.notes/note';
    const refused = await stack
      .planInstall(
        manifest({
          requests: [
            { baseId: note, actions: ['create'] },
            { baseId: note, actions: ['read-any'] },
          ],
        }),
        { did: APP_DID },
      )
      .catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(StackValidationError);
    expect((refused as StackValidationError).errors.map((e) => e.path)).toEqual([
      'requests[1].baseId',
    ]);
  });

  test('applies a manifest only while it plans to the approved fingerprint', async () => {
    const reviewed = await stack.planInstall(manifest(), { did: APP_DID });
    await stack.defineType(manifest().types[0]!);

    const approve = (fingerprint: string) =>
      stack.installApp(manifest(), { did: APP_DID, fingerprint });
    await expect(approve(reviewed.fingerprint)).rejects.toThrow(StackConflictError);
    expect((await stack.query({ filter: { baseId: '_install' } })).records).toEqual([]);

    const fresh = await stack.planInstall(manifest(), { did: APP_DID });
    const record = await approve(fresh.fingerprint);
    expect(record.content).toMatchObject({ appId: 'com.example.notes' });
  });

  test('an approval of one manifest does not apply another', async () => {
    const reviewed = await stack.planInstall(manifest(), { did: APP_DID });
    await expect(
      stack.installApp(manifest({ version: '2.0.0' }), {
        did: APP_DID,
        fingerprint: reviewed.fingerprint,
      }),
    ).rejects.toThrow(StackConflictError);
  });

  test('the plan lists every type it would write, commons types included', async () => {
    const commons = { id: COMMONS_NOTE, name: 'Note', schema: { body: { kind: 'text' } } } as const;
    const plan = await stack.planInstall(manifest({ types: [manifest().types[0]!, commons] }), {
      did: APP_DID,
    });
    expect(plan.typeChanges).toEqual([
      { id: NOTE_1, change: 'new' },
      { id: COMMONS_NOTE, change: 'new' },
    ]);
    await apply(plan);

    const renamed = await stack.planInstall(
      manifest({ types: [{ ...manifest().types[0]!, name: 'Memo' }] }),
      { did: APP_DID },
    );
    expect(renamed.typeChanges).toEqual([{ id: NOTE_1, change: 'name' }]);
    expect(isPlanEmpty(renamed)).toBe(false);

    const widened = await stack.planInstall(
      manifest({
        types: [
          { ...manifest().types[0]!, schema: { text: { kind: 'text' }, x: { kind: 'string' } } },
        ],
      }),
      { did: APP_DID },
    );
    expect(widened.typeChanges).toEqual([{ id: NOTE_1, change: 'schema' }]);
  });

  test('the plan names the keys already linked, whose grants it also sets', async () => {
    expect((await stack.planInstall(manifest(), { did: APP_DID })).linkedKeys).toEqual([]);
    await install(manifest());
    const plan = await stack.planInstall(manifest({ requests: MIGRATING }), { did: OTHER_DID });
    expect(plan.newKey).toBe(true);
    expect(plan.linkedKeys).toEqual([APP_DID]);
  });

  test('a key whose _app card was soft-deleted is new to the plan', async () => {
    await install(manifest());
    const card = (await stack.query({ filter: { baseId: '_app' } })).records[0]!;
    await stack.delete(card.id);

    const plan = await stack.planInstall(manifest(), { did: APP_DID });
    expect(plan.newKey).toBe(true);
    expect(plan.linkedKeys).toEqual([]);
    expect(isPlanEmpty(plan)).toBe(false);
  });

  test('a plan made before a type was defined is refused', async () => {
    const plan = await stack.planInstall(manifest(), { did: APP_DID });
    await stack.defineType(manifest().types[0]!);
    await expect(apply(plan)).rejects.toThrow(StackConflictError);
  });

  test('a key registered to another app is refused', async () => {
    await stack.create('_app@1', { appId: 'com.example.other', name: 'Other', did: APP_DID });
    await expect(stack.planInstall(manifest(), { did: APP_DID })).rejects.toThrow(
      StackConflictError,
    );
  });

  test('system types can be neither defined nor requested when ungrantable', async () => {
    await expect(
      stack.planInstall(manifest({ types: [{ id: '_entity@2', name: 'Entity', schema: {} }] }), {
        did: APP_DID,
      }),
    ).rejects.toThrow(StackValidationError);
    await expect(
      stack.planInstall(manifest({ requests: [{ baseId: '_install', actions: ['create'] }] }), {
        did: APP_DID,
      }),
    ).rejects.toThrow(StackValidationError);
  });

  test('requests outside the app’s own namespace name the family’s owner', async () => {
    const plan = await stack.planInstall(
      manifest({
        requests: [
          { baseId: 'com.example.notes/note', actions: ['create'] },
          { baseId: 'com.example.tags/tag', actions: ['read-any'] },
          { baseId: 'org.haverstack/note', actions: ['read-any'] },
          { baseId: '_entity', actions: ['read-any'] },
        ],
      }),
      { did: APP_DID },
    );
    const expected = [
      { baseId: 'com.example.tags/tag', actions: ['read-any'], owner: 'com.example.tags' },
      { baseId: 'org.haverstack/note', actions: ['read-any'], owner: 'commons' },
      { baseId: '_entity', actions: ['read-any'], owner: 'system' },
    ];
    expect(plan.foreignRequests).toEqual(expected);
  });

  test('another app’s family can be used through a request, never defined', async () => {
    await install(
      manifest({
        appId: 'com.example.tags',
        name: 'Tags',
        types: [{ id: TAG_1, name: 'Tag', schema: { label: { kind: 'string' } } }],
        requests: [],
      }),
      OTHER_DID,
    );
    await expect(
      stack.planInstall(manifest({ types: [{ id: TAG_1, name: 'Tag', schema: {} }] }), {
        did: APP_DID,
      }),
    ).rejects.toThrow(StackValidationError);

    const record = await install(
      manifest({ requests: [{ baseId: 'com.example.tags/tag', actions: ['read-any'] }] }),
    );
    expect(await linkedGrants(record)).toEqual([
      {
        baseId: 'com.example.tags/tag',
        actions: ['read-any'],
        grantee: { kind: 'entity', entityId: APP_DID },
      },
    ]);
  });

  test('commons types are defined by an install but never claimed', async () => {
    const record = await install(
      manifest({
        types: [
          ...manifest().types,
          { id: COMMONS_NOTE, name: 'Note', schema: { body: { kind: 'text' } } },
        ],
      }),
    );
    expect(await stack.getType(COMMONS_NOTE)).not.toBeNull();
    expect(record.content.defines).toEqual([NOTE_1]);
  });
});

describe("a manifest's schemas", () => {
  const NEW_1 = 'com.example.notes/new@1';
  const withNew = (schema: unknown): AppManifest =>
    manifest({
      types: [
        { id: NEW_1, name: 'New', schema: { body: { kind: 'text' } } },
        { id: NOTE_1, name: 'Note', schema: schema as AppManifest['types'][number]['schema'] },
      ],
    });

  test('a non-additive change to a defined type is refused at plan time', async () => {
    await install(manifest());
    await expect(
      stack.planInstall(withNew({ text: { kind: 'number' } }), { did: APP_DID }),
    ).rejects.toThrow(StackSchemaDriftError);
  });

  test('a malformed schema is refused at plan time, defined type or not', async () => {
    for (const schema of [null, { text: { kind: 'object' } }]) {
      await expect(stack.planInstall(withNew(schema), { did: APP_DID })).rejects.toThrow(
        StackValidationError,
      );
    }
    await install(manifest());
    for (const schema of [null, { text: { kind: 'object' } }]) {
      await expect(stack.planInstall(withNew(schema), { did: APP_DID })).rejects.toThrow(
        StackValidationError,
      );
    }
  });

  test('a schema declaring a reserved or unaddressable field name is refused', async () => {
    await expect(
      stack.planInstall(withNew({ 'a.b': { kind: 'text' } }), { did: APP_DID }),
    ).rejects.toThrow(StackValidationError);
  });

  test('a type listed twice is refused', async () => {
    const m = manifest({ types: [...manifest().types, ...manifest().types] });
    await expect(stack.planInstall(m, { did: APP_DID })).rejects.toThrow(StackValidationError);
  });

  test('a refused manifest writes none of its types', async () => {
    await install(manifest());
    await expect(install(withNew({ text: { kind: 'number' } }))).rejects.toThrow(
      StackSchemaDriftError,
    );
    expect(await stack.getType(NEW_1)).toBeNull();
  });
});

describe('what an installed app sees', () => {
  test('each linked key can read its own install, and no one else can', async () => {
    const record = await install(manifest());
    expect((await stack.asEntity(APP_DID).get(record.id))?.content).toEqual(record.content);
    expect(
      (await stack.asEntity(APP_DID).query({ filter: { baseId: '_install' } })).records,
    ).toHaveLength(1);
    expect(await stack.asEntity(PERSON).get(record.id)).toBeNull();
  });

  test('a key no longer linked loses read on the install; other readers keep it', async () => {
    await install(manifest());
    const record = await install(manifest(), OTHER_DID);
    await stack.editAccess(record.id, [
      {
        op: 'add',
        association: {
          kind: 'permission',
          label: 'read',
          grantee: { kind: 'entity', entityId: PERSON },
        },
      },
    ]);
    const otherCard = (await stack.query({ filter: { baseId: '_app' } })).records.find(
      (r) => (r.content as AppContent).did === OTHER_DID,
    )!;
    await stack.delete(otherCard.id);

    await install(manifest());
    expect(await stack.asEntity(OTHER_DID).get(record.id)).toBeNull();
    expect(await stack.asEntity(APP_DID).get(record.id)).not.toBeNull();
    expect(await stack.asEntity(PERSON).get(record.id)).not.toBeNull();
  });

  test('a plan keeps its own copy of the manifest, whatever happens to the caller’s object', async () => {
    const m = manifest();
    const plan = await stack.planInstall(m, { did: APP_DID });
    m.requests.push({ baseId: 'com.example.notes/note', actions: ['delete-any'] });
    const record = await apply(plan);
    expect(record.content.requests).toEqual(manifest().requests);
  });

  test('an approval refuses a manifest changed after its plan', async () => {
    const plan = await stack.planInstall(manifest(), { did: APP_DID });
    plan.manifest.requests.push({ baseId: '_entity', actions: ['read-any'] });
    await expect(apply(plan)).rejects.toThrow(StackConflictError);
  });

  test('a plan is empty only once its key is installed and nothing would change', async () => {
    expect(isPlanEmpty(await stack.planInstall(manifest(), { did: APP_DID }))).toBe(false);
    await install(manifest());
    expect(isPlanEmpty(await stack.planInstall(manifest(), { did: APP_DID }))).toBe(true);
    expect(isPlanEmpty(await stack.planInstall(manifest(), { did: OTHER_DID }))).toBe(false);
    expect(isPlanEmpty(await stack.planInstall(manifest({ requests: [] }), { did: APP_DID }))).toBe(
      false,
    );
    await stack.uninstallApp('com.example.notes');
    expect(isPlanEmpty(await stack.planInstall(manifest(), { did: APP_DID }))).toBe(false);
  });

  test('a manifest that changes only name or version is not an empty plan', async () => {
    await install(manifest());
    for (const change of [{ name: 'Notes+' }, { version: '1.0.1' }]) {
      expect(
        isPlanEmpty(await stack.planInstall(manifest(change), { did: APP_DID })),
        JSON.stringify(change),
      ).toBe(false);
    }
    const bumped = await stack.planInstall(manifest({ version: '1.0.1' }), { did: APP_DID });
    const record = await apply(bumped);
    expect(record.content).toMatchObject({ version: '1.0.1' });
  });

  test('narrowing a request revokes the grant actions it drops', async () => {
    await install(manifest({ requests: MIGRATING }));
    const narrowed = await stack.planInstall(
      manifest({ requests: [{ baseId: 'com.example.notes/note', actions: ['read-any'] }] }),
      { did: APP_DID },
    );
    expect(narrowed.requestsRemoved).toEqual(MIGRATING);
    const record = await apply(narrowed);
    expect((await linkedGrants(record)).flatMap((g) => g.actions)).not.toContain('update-any');
  });

  test('requests compare as sets of actions', async () => {
    const reordered = (actions: ('create' | 'read-any')[]) =>
      manifest({ requests: [{ baseId: 'com.example.notes/note', actions }] });
    await install(reordered(['read-any', 'create']));
    expect(
      isPlanEmpty(await stack.planInstall(reordered(['create', 'read-any']), { did: APP_DID })),
    ).toBe(true);
  });
});

describe('the _install record', () => {
  test('defines names only families in the install’s own namespace', async () => {
    for (const id of [NOTE_2, COMMONS_NOTE, '_grant@1']) {
      await expect(
        stack.create<InstallContent>('_install@1', {
          appId: 'com.example.rival',
          name: 'Rival',
          defines: [id],
          requests: [],
        }),
      ).rejects.toThrow(StackValidationError);
    }
  });

  test('a request naming an action twice is refused, as on every action list', async () => {
    const refused = await stack
      .create<InstallContent>('_install@1', {
        appId: 'com.example.notes',
        name: 'Notes',
        defines: [],
        requests: [{ baseId: 'com.example.notes/note', actions: ['read-any', 'read-any'] }],
      })
      .catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(StackValidationError);
    expect((refused as StackValidationError).errors.map((e) => e.path)).toEqual([
      'requests[0].actions[1]',
    ]);
  });

  test('a family requested twice or a version defined twice is refused, as in a manifest', async () => {
    const refused = await stack
      .create<InstallContent>('_install@1', {
        appId: 'com.example.notes',
        name: 'Notes',
        defines: [NOTE_1, NOTE_1],
        requests: [
          { baseId: 'com.example.notes/note', actions: ['create'] },
          { baseId: 'com.example.notes/note', actions: ['read-any'] },
        ],
      })
      .catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(StackValidationError);
    expect((refused as StackValidationError).errors.map((e) => e.path)).toEqual([
      'defines[1]',
      'requests[1].baseId',
    ]);
  });

  test('one install answers for each appId, and appId is immutable', async () => {
    const record = await install(manifest());
    await expect(
      stack.create<InstallContent>('_install@1', {
        appId: 'com.example.notes',
        name: 'Notes again',
        defines: [],
        requests: [],
      }),
    ).rejects.toThrow(StackConflictError);
    await expect(stack.patchContent(record.id, { appId: 'com.example.other' })).rejects.toThrow(
      StackValidationError,
    );
  });

  test('cannot be granted, and only the owner acting alone writes one', async () => {
    await expect(
      stack.grantType('_install', {
        actions: ['create'],
        grantee: { kind: 'entity', entityId: PERSON },
      }),
    ).rejects.toThrow(StackValidationError);

    const record = await install(manifest());
    await stack.editAccess(
      record.id,
      (['read', 'write'] as const)
        .map((label) => ({
          kind: 'permission' as const,
          label,
          grantee: { kind: 'entity' as const, entityId: PERSON },
        }))
        .map((association) => ({ op: 'add' as const, association })),
    );
    await expect(
      stack.asEntity(PERSON).patchContent(record.id, { name: 'Renamed' }),
    ).rejects.toThrow(StackPermissionError);
  });
});

describe('uninstallApp()', () => {
  test('withdraws the grants, keeps the card, and a later install restores it', async () => {
    const record = await install(manifest());
    const removed = await stack.uninstallApp('com.example.notes');
    expect(removed.deletedAt).toBeDefined();
    expect(await stack.listTypeGrants()).toHaveLength(0);
    expect((await stack.query({ filter: { baseId: '_app' } })).records).toHaveLength(1);

    const again = await install(manifest());
    expect(again.id).toBe(record.id);
    expect(again.deletedAt).toBeUndefined();
    expect(await stack.listTypeGrants()).toHaveLength(1);
  });

  test('installing again through a new key restores every linked key, and the plan names them', async () => {
    await install(manifest());
    await stack.uninstallApp('com.example.notes');
    const plan = await stack.planInstall(manifest(), { did: OTHER_DID });
    expect(plan).toMatchObject({ newKey: true, linkedKeys: [APP_DID] });
    expect(plan.existing?.deletedAt).toBeDefined();

    const grantees = (await linkedGrants(await apply(plan))).map((g) => g.grantee);
    expect(grantees).toHaveLength(2);
    expect(grantees).toEqual(
      expect.arrayContaining([
        { kind: 'entity', entityId: APP_DID },
        { kind: 'entity', entityId: OTHER_DID },
      ]),
    );
  });

  test('an unknown appId is not found', async () => {
    await expect(stack.uninstallApp('com.example.none')).rejects.toThrow(StackNotFoundError);
  });
});

describe('commitMigration() for an installed app', () => {
  async function installForMigration(requests = MIGRATING) {
    await install(manifest({ types: [manifest().types[0]!, NOTE_2_TYPE], requests }));
    return stack.create(NOTE_1, { text: 'hello' });
  }

  test('the app may migrate within its own families to an approved version', async () => {
    const note = await installForMigration();
    const migrated = await stack
      .asEntity(APP_DID)
      .commitMigration(note.id, NOTE_2, { text: 'hello', pinned: false });
    expect(migrated.typeId).toBe(NOTE_2);
    expect(migrated.updatedBy).toEqual({ subjectId: APP_DID });
  });

  test('new content may reference only files the app can already read', async () => {
    const withPhoto = {
      ...NOTE_2_TYPE,
      schema: { text: { kind: 'text' }, photo: { kind: 'file-ref' } },
    } as const;
    await install(manifest({ types: [manifest().types[0]!, withPhoto], requests: MIGRATING }));
    const note = await stack.create(NOTE_1, { text: 'hello' });
    const owners = await stack.putAttachment(new Uint8Array([1, 2, 3]), { mimeType: 'image/png' });
    await expect(
      stack
        .asEntity(APP_DID)
        .commitMigration(note.id, NOTE_2, { text: 'hello', photo: owners.content.fileId }),
    ).rejects.toThrow(StackPermissionError);
    expect((await stack.get(note.id))!.typeId).toBe(NOTE_1);
  });

  test('a soft-deleted record waits for an undelete', async () => {
    const note = await installForMigration();
    await stack.delete(note.id);
    await expect(
      stack.asEntity(APP_DID).commitMigration(note.id, NOTE_2, { text: 'overwritten' }),
    ).rejects.toThrow(StackConflictError);
    const tombstone = (await stack.get(note.id, { includeDeleted: true }))!;
    expect(tombstone.typeId).toBe(NOTE_1);
    expect(tombstone.content).toEqual({ text: 'hello' });
  });

  test('update-any has to be requested', async () => {
    const note = await installForMigration([
      { baseId: 'com.example.notes/note', actions: ['read-any', 'update-own'] },
    ]);
    await expect(
      stack.asEntity(APP_DID).commitMigration(note.id, NOTE_2, { text: 'hello' }),
    ).rejects.toThrow(StackPermissionError);
  });

  test('a version the owner has not approved is refused', async () => {
    const note = await installForMigration();
    await stack.defineType({ id: 'com.example.notes/note@3', name: 'Note', schema: {} });
    await expect(
      stack.asEntity(APP_DID).commitMigration(note.id, 'com.example.notes/note@3', {}),
    ).rejects.toThrow(StackPermissionError);
  });

  test('a family the install does not claim is refused', async () => {
    const note = await installForMigration();
    await stack.defineType({ id: 'org.example/other@1', name: 'Other', schema: {} });
    await stack.grantType('org.example/other', {
      actions: ['read-any', 'update-any'],
      grantee: { kind: 'entity', entityId: APP_DID },
    });
    await expect(
      stack.asEntity(APP_DID).commitMigration(note.id, 'org.example/other@1', {}),
    ).rejects.toThrow(StackPermissionError);
  });

  test('a commons family is never the app’s to migrate', async () => {
    await install(
      manifest({
        types: [
          { id: COMMONS_NOTE, name: 'Note', schema: { body: { kind: 'text' } } },
          { id: 'org.haverstack/note@2', name: 'Note', schema: { body: { kind: 'text' } } },
        ],
        requests: [{ baseId: 'org.haverstack/note', actions: ['read-any', 'update-any'] }],
      }),
    );
    const note = await stack.create(COMMONS_NOTE, { body: 'hi' });
    await expect(
      stack.asEntity(APP_DID).commitMigration(note.id, 'org.haverstack/note@2', { body: 'hi' }),
    ).rejects.toThrow(StackPermissionError);
  });

  test('the app acting for someone else, or a key not linked to the install, is refused', async () => {
    const note = await installForMigration();
    for (const entityId of [PERSON, OTHER_DID]) {
      await stack.grantType('com.example.notes/note', {
        actions: ['read-any', 'update-any'],
        grantee: { kind: 'entity', entityId },
      });
    }
    await expect(
      stack
        .asActor({ principalId: APP_DID, subjectId: PERSON })
        .commitMigration(note.id, NOTE_2, { text: 'hello' }),
    ).rejects.toThrow(StackPermissionError);
    await expect(
      stack.asEntity(OTHER_DID).commitMigration(note.id, NOTE_2, { text: 'hello' }),
    ).rejects.toThrow(StackPermissionError);
  });

  test('restoring a snapshot from another of its families passes the same gate', async () => {
    const MEMO_1 = 'com.example.notes/memo@1';
    await install(
      manifest({
        types: [
          manifest().types[0]!,
          { id: MEMO_1, name: 'Memo', schema: { text: { kind: 'text' } } },
        ],
        requests: [
          ...MIGRATING,
          { baseId: 'com.example.notes/memo', actions: ['read-any', 'update-any'] },
        ],
      }),
    );
    const note = await stack.create(NOTE_1, { text: 'hello' });
    await stack.commitMigration(note.id, MEMO_1, { text: 'hello' });
    const restored = await stack.asEntity(APP_DID).restoreVersion(note.id, 1);
    expect(restored.typeId).toBe(NOTE_1);
    await stack.commitMigration(note.id, MEMO_1, { text: 'again' });
    await stack.grantType('com.example.notes/memo', {
      actions: ['read-any', 'update-any'],
      grantee: { kind: 'entity', entityId: PERSON },
    });
    await expect(
      stack.asActor({ principalId: APP_DID, subjectId: PERSON }).restoreVersion(note.id, 1),
    ).rejects.toThrow(StackPermissionError);
    expect((await stack.get(note.id))!.typeId).toBe(MEMO_1);
  });

  test('a soft-deleted record refuses a restore with a conflict, across families or within one', async () => {
    const MEMO_1 = 'com.example.notes/memo@1';
    await install(
      manifest({
        types: [
          manifest().types[0]!,
          NOTE_2_TYPE,
          { id: MEMO_1, name: 'Memo', schema: { text: { kind: 'text' } } },
        ],
        requests: [
          ...MIGRATING,
          { baseId: 'com.example.notes/memo', actions: ['read-any', 'update-any'] },
        ],
      }),
    );
    const across = await stack.create(NOTE_1, { text: 'hello' });
    await stack.commitMigration(across.id, MEMO_1, { text: 'hello' });
    await stack.delete(across.id);
    await expect(stack.asEntity(APP_DID).restoreVersion(across.id, 1)).rejects.toThrow(
      StackConflictError,
    );
    const within = await stack.create(NOTE_1, { text: 'hello' });
    await stack.commitMigration(within.id, NOTE_2, { text: 'hello', pinned: false });
    await stack.delete(within.id);
    await expect(stack.asEntity(APP_DID).restoreVersion(within.id, 1)).rejects.toThrow(
      StackConflictError,
    );
  });

  test('an uninstalled app may no longer migrate', async () => {
    const note = await installForMigration();
    await stack.uninstallApp('com.example.notes');
    await stack.grantType('com.example.notes/note', {
      actions: ['read-any', 'update-any'],
      grantee: { kind: 'entity', entityId: APP_DID },
    });
    await expect(
      stack.asEntity(APP_DID).commitMigration(note.id, NOTE_2, { text: 'hello' }),
    ).rejects.toThrow(StackPermissionError);
  });
});

describe('migrating into a family the app doesn’t own', () => {
  const NOTE_FAMILY = 'com.example.notes/note';
  const COMMONS_TYPE = { id: COMMONS_NOTE, name: 'Note', schema: { text: { kind: 'text' } } };
  const INTO = [{ from: NOTE_FAMILY, to: COMMONS_NOTE }];

  const graduating = (overrides: Partial<AppManifest> = {}): AppManifest =>
    manifest({
      types: [NOTE_1_TYPE, COMMONS_TYPE as AppManifest['types'][number]],
      requests: [...MIGRATING, { baseId: 'org.haverstack/note', actions: ['create'] }],
      migratesInto: INTO,
      ...overrides,
    });

  const graduate = (id: string, to = COMMONS_NOTE) =>
    stack.asEntity(APP_DID).commitMigration(id, to, { text: 'hello' });

  test('the approved move is admitted, with create alone on the target', async () => {
    const record = await install(graduating());
    expect(record.content.migratesInto).toEqual(INTO);
    expect(record.content.defines).toEqual([NOTE_1]);
    const note = await stack.create(NOTE_1, { text: 'hello' });
    const migrated = await graduate(note.id);
    expect(migrated.typeId).toBe(COMMONS_NOTE);
    expect(migrated.updatedBy).toEqual({ subjectId: APP_DID });
  });

  test('the app’s own migrateAll() carries its listed records across', async () => {
    await install(graduating());
    const note = await stack.create(NOTE_1, { text: 'hello' });
    const scoped = stack.asEntity(APP_DID);
    // The app's side of the wire: its sweep and commits answered by its scoped view.
    const remote = Object.assign(await MemoryAdapter.open({ ownerEntityId: OWNER }), {
      getType: scoped.getType.bind(scoped),
      listTypes: scoped.listTypes.bind(scoped),
      queryRecords: ({ filter, limit }: { filter: { typeId?: string }; limit?: number }) =>
        scoped.query({ filter: { typeId: filter.typeId, includeDeleted: true }, limit }),
      commitMigration: (id: string, to: string, content: Record<string, unknown>) =>
        scoped.commitMigration(id, to, content),
    });
    const app = await Stack.open(remote as unknown as MemoryAdapter, {
      migrations: [
        migration(
          NOTE_1_TYPE,
          typeHandle({ id: COMMONS_NOTE, name: 'Note', schema: { text: { kind: 'text' } } }),
          ({ fields }) => fields({}),
        ),
      ],
    });
    expect(await app.migrateAll(NOTE_FAMILY, { sweep: 'listed' })).toEqual({
      migrated: 1,
      skipped: 0,
    });
    expect(await stack.get(note.id)).toMatchObject({
      typeId: COMMONS_NOTE,
      content: { text: 'hello' },
    });
  });

  test('without an approved entry, no grant admits it', async () => {
    await install(
      graduating({
        migratesInto: undefined,
        requests: [
          ...MIGRATING,
          { baseId: 'org.haverstack/note', actions: ['create', 'read-any', 'update-any'] },
        ],
      }),
    );
    const note = await stack.create(NOTE_1, { text: 'hello' });
    await expect(graduate(note.id)).rejects.toThrow(StackPermissionError);
  });

  test('an entry admits nothing without update-any on the source and create on the target', async () => {
    for (const requests of [
      MIGRATING,
      [
        { baseId: NOTE_FAMILY, actions: ['read-any', 'update-own'] },
        { baseId: 'org.haverstack/note', actions: ['create'] },
      ] as AppManifest['requests'],
    ]) {
      await install(graduating({ requests }));
      const note = await stack.create(NOTE_1, { text: 'hello' });
      await expect(graduate(note.id)).rejects.toThrow(StackPermissionError);
    }
  });

  test('an entry covers one source family and one target version', async () => {
    const MEMO_1 = 'com.example.notes/memo@1';
    const memo = { id: MEMO_1, name: 'Memo', schema: { text: { kind: 'text' } } } as const;
    await install(
      graduating({
        types: [...graduating().types, memo],
        requests: [
          ...graduating().requests,
          { baseId: 'com.example.notes/memo', actions: ['read-any', 'update-any'] },
        ],
      }),
    );
    await stack.defineType({ ...memo, id: 'org.haverstack/note@2', name: 'Note' });
    const note = await stack.create(NOTE_1, { text: 'hello' });
    await expect(graduate(note.id, 'org.haverstack/note@2')).rejects.toThrow(StackPermissionError);
    const other = await stack.create(MEMO_1, { text: 'hello' });
    await expect(graduate(other.id)).rejects.toThrow(StackPermissionError);
  });

  test('the move is one way: a restore back out is refused', async () => {
    await install(
      graduating({
        requests: [
          ...MIGRATING,
          { baseId: 'org.haverstack/note', actions: ['create', 'read-any', 'update-any'] },
        ],
      }),
    );
    const note = await stack.create(NOTE_1, { text: 'hello' });
    await graduate(note.id);
    await expect(stack.asEntity(APP_DID).restoreVersion(note.id, 1)).rejects.toThrow(
      StackPermissionError,
    );
    expect((await stack.restoreVersion(note.id, 1)).typeId).toBe(NOTE_1);
  });

  test('a delegated request, an unlinked key and an uninstalled app are refused', async () => {
    await install(graduating());
    const note = await stack.create(NOTE_1, { text: 'hello' });
    const content = { text: 'hello' };
    for (const entityId of [PERSON, OTHER_DID]) {
      for (const r of graduating().requests) {
        await stack.grantType(r.baseId, {
          actions: r.actions,
          grantee: { kind: 'entity', entityId },
        });
      }
    }
    await expect(
      stack
        .asActor({ principalId: APP_DID, subjectId: PERSON })
        .commitMigration(note.id, COMMONS_NOTE, content),
    ).rejects.toThrow(StackPermissionError);
    await expect(
      stack.asEntity(OTHER_DID).commitMigration(note.id, COMMONS_NOTE, content),
    ).rejects.toThrow(StackPermissionError);

    await stack.uninstallApp('com.example.notes');
    for (const r of graduating().requests) {
      await stack.grantType(r.baseId, {
        actions: r.actions,
        grantee: { kind: 'entity', entityId: APP_DID },
      });
    }
    await expect(graduate(note.id)).rejects.toThrow(StackPermissionError);
  });

  test('new content may reference only files the app can already read', async () => {
    const withPhoto = { ...COMMONS_TYPE, schema: { photo: { kind: 'file-ref' } } };
    await install(graduating({ types: [NOTE_1_TYPE, withPhoto as AppManifest['types'][number]] }));
    const note = await stack.create(NOTE_1, { text: 'hello' });
    const owners = await stack.putAttachment(new Uint8Array([1, 2, 3]), { mimeType: 'image/png' });
    await expect(
      stack
        .asEntity(APP_DID)
        .commitMigration(note.id, COMMONS_NOTE, { photo: owners.content.fileId }),
    ).rejects.toThrow(StackPermissionError);
  });

  test('the plan shows an added and a removed entry, and neither is empty', async () => {
    await install(graduating({ migratesInto: [] }));
    const added = await stack.planInstall(graduating(), { did: APP_DID });
    expect(added).toMatchObject({ migrationsAdded: INTO, migrationsRemoved: [] });
    expect(isPlanEmpty(added)).toBe(false);
    await apply(added);
    expect(isPlanEmpty(await stack.planInstall(graduating(), { did: APP_DID }))).toBe(true);

    const removed = await stack.planInstall(graduating({ migratesInto: undefined }), {
      did: APP_DID,
    });
    expect(removed).toMatchObject({ migrationsAdded: [], migrationsRemoved: INTO });
    expect(isPlanEmpty(removed)).toBe(false);
    expect((await apply(removed)).content).not.toHaveProperty('migratesInto');
    const note = await stack.create(NOTE_1, { text: 'hello' });
    await expect(graduate(note.id)).rejects.toThrow(StackPermissionError);
  });

  test('a fingerprint reads the list as a set, and an empty one as none', async () => {
    const more = [...INTO, { from: NOTE_FAMILY, to: 'org.haverstack/article@1' }];
    const print = async (migratesInto: AppManifest['migratesInto']) =>
      (await stack.planInstall(graduating({ migratesInto }), { did: APP_DID })).fingerprint;
    expect(await print(more)).toBe(await print([...more].reverse()));
    expect(await print([])).toBe(await print(undefined));
    expect(await print(more)).not.toBe(await print(INTO));
  });

  test('an upgrade may migrate from a family only an earlier manifest listed', async () => {
    await install(manifest());
    const plan = await stack.planInstall(
      graduating({ types: [COMMONS_TYPE as AppManifest['types'][number]] }),
      { did: APP_DID },
    );
    expect(plan.migrationsAdded).toEqual(INTO);
    expect((await apply(plan)).content.migratesInto).toEqual(INTO);
  });

  test.each([
    [
      'a source the app doesn’t define',
      { from: 'com.example.notes/memo', to: COMMONS_NOTE },
      'from',
    ],
    [
      'a source it doesn’t own',
      { from: 'org.haverstack/note', to: 'com.example.tags/tag@1' },
      'from',
    ],
    ['a target family with no version', { from: NOTE_FAMILY, to: 'org.haverstack/note' }, 'to'],
    ['a system target', { from: NOTE_FAMILY, to: '_attachment@1' }, 'to'],
    ['a target of its own', { from: NOTE_FAMILY, to: NOTE_1 }, 'to'],
  ])('%s is refused in a manifest and in an _install alike', async (_, entry, field) => {
    const { appId, name, requests } = graduating();
    for (const attempt of [
      () => stack.planInstall(graduating({ migratesInto: [entry] }), { did: APP_DID }),
      () =>
        stack.create<InstallContent>('_install@1', {
          appId,
          name,
          requests,
          defines: [NOTE_1],
          migratesInto: [entry],
        }),
    ]) {
      const refused = await attempt().catch((e: unknown) => e);
      expect(refused).toBeInstanceOf(StackValidationError);
      expect((refused as StackValidationError).errors.map((e) => e.path)).toEqual([
        `migratesInto[0].${field}`,
      ]);
    }
  });

  test('an entry listed twice is refused', async () => {
    await expect(
      stack.planInstall(graduating({ migratesInto: [...INTO, ...INTO] }), { did: APP_DID }),
    ).rejects.toThrow(StackValidationError);
  });
});

describe("migrateAll({ sweep: 'listed' })", () => {
  test('migrates live, listed records and counts the deleted ones it passed over', async () => {
    stack = await Stack.open(await MemoryAdapter.open({ ownerEntityId: OWNER }), {
      migrations: [
        migration(NOTE_1_TYPE, NOTE_2_TYPE, ({ fields, constant }) =>
          fields({ pinned: constant(false) }),
        ),
      ],
    });
    await stack.defineType(NOTE_1_TYPE);
    await stack.defineType(NOTE_2_TYPE);
    const live = await stack.create(NOTE_1, { text: 'a' });
    const deleted = await stack.create(NOTE_1, { text: 'b' });
    await stack.delete(deleted.id);
    const unlisted = await stack.create(NOTE_1, { text: 'c' }, { unlisted: true });

    expect(await stack.migrateAll('com.example.notes/note', { sweep: 'listed' })).toEqual({
      migrated: 1,
      skipped: 1,
    });
    expect((await stack.get(live.id))!.typeId).toBe(NOTE_2);
    expect((await stack.get(deleted.id, { includeDeleted: true }))!.typeId).toBe(NOTE_1);
    expect((await stack.get(unlisted.id))!.typeId).toBe(NOTE_1);

    expect(await stack.migrateAll('com.example.notes/note')).toEqual({ migrated: 2, skipped: 0 });
  });
});

describe('the _app card an install registers', () => {
  test('is the owner’s, carrying the manifest’s name', async () => {
    await install(manifest());
    const card = (await stack.query({ filter: { baseId: '_app' } })).records[0]!;
    expect((card.content as AppContent).name).toBe('Notes');
    expect(card.createdBy).toBeUndefined();
  });
});

describe('answerInstall()', () => {
  test("answers pending for the request's own key until the owner installs it", async () => {
    const scoped = stack.asEntity(APP_DID);
    expect(await scoped.answerInstall(manifest())).toEqual({ status: 'pending' });
    const install = await apply(await stack.planInstall(manifest(), { did: APP_DID }));
    expect(await scoped.answerInstall(manifest())).toEqual({ status: 'installed', install });
  });

  test('an app authenticated as a did:web is planned and granted under that DID', async () => {
    const did = 'did:web:notes.example.com';
    expect(await stack.asEntity(did).answerInstall(manifest())).toEqual({ status: 'pending' });
    const plan = await stack.planInstall(manifest(), { did });
    expect(plan.did).toBe(did);
    const record = await apply(plan);
    expect((await linkedGrants(record)).map((g) => g.grantee)).toEqual([
      { kind: 'entity', entityId: did },
    ]);
  });

  test('a new key asking under an installed appId is pending, not joined to it', async () => {
    const before = await install(manifest());
    expect(await stack.asEntity(OTHER_DID).answerInstall(manifest())).toEqual({
      status: 'pending',
    });
    expect(await stack.get(before.id)).toEqual(before);
    expect(await stack.listTypeGrants()).toHaveLength(1);
  });

  test('a changed manifest is pending again', async () => {
    await install(manifest());
    const result = await stack.asEntity(APP_DID).answerInstall(manifest({ version: '2.0.0' }));
    expect(result).toEqual({ status: 'pending' });
  });

  test.each([
    ['an anonymous request', () => stack.asEntity(null)],
    ['a key acting for someone', () => stack.asActor({ principalId: APP_DID, subjectId: PERSON })],
  ])('refuses %s', async (_, scope) => {
    await expect(scope().answerInstall(manifest())).rejects.toThrow(StackPermissionError);
  });
});
