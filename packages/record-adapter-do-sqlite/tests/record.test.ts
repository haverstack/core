/**
 * Targeted subset, not a 1:1 port of record-adapter-sqlite's suite — that
 * suite already proves SharedSqlRecordLogic's correctness once. What's
 * unique to this adapter and worth proving again, against the real
 * Workers runtime (@cloudflare/vitest-pool-workers), not `environment:
 * 'node'`: the executor's translation of get/all/run onto SqlStorage's
 * cursor API, FK/unique constraint mapping, FTS5, cursor-codec pagination,
 * and — the one thing that can't be assumed — that
 * exec.transaction() reaching ctx.storage.transactionSync() actually
 * rolls back a rejected mutation's partial writes (see the
 * mid-transaction-failure test below), since DO SQLite has no raw
 * BEGIN/COMMIT/ROLLBACK to fall back on if that wiring were wrong.
 */
import { env } from 'cloudflare:test';
import { describe, test, expect } from 'vitest';
import type {
  DeepReadonly,
  StackRecord,
  QueryResult,
  AssociationEdit,
  DataAssociation,
  RecordVersion,
  RecordJournalEntry,
  StackType,
  StackCapabilities,
} from '@haverstack/core';
import type { AdapterQuery, Reach, RecordHistory } from '@haverstack/core/adapter';
import { resolveQuery } from '@haverstack/core/adapter';

/**
 * A Durable Object is a separate JS realm from the test file's own — even
 * colocated, an RPC call across that boundary reconstructs a thrown Error
 * as a generic object carrying the same enumerable properties (message,
 * name, code, and any custom fields like recordId), but NOT the original
 * class's prototype chain. `instanceof StackConflictError` fails on the
 * far side of that boundary even though the error is genuinely a
 * StackConflictError inside the DO; `.code` (StackError's discriminant,
 * see packages/core/src/stack/stack.ts) is what survives and what these tests
 * assert on instead. record-adapter-sqlite's tests never hit this because
 * everything there runs in one process.
 */

/**
 * Cloudflare's automatic RPC type inference for a DurableObjectStub
 * collapses to `never` for several of TestRecordAdapterDO's methods —
 * StackRecord/QueryResult/Association are ordinary data types and the
 * runtime call works correctly (see the assertions below), but the
 * recursive type transformation the RPC types apply to a class with this
 * many methods and this much optional/union structure in their signatures
 * doesn't resolve. Declaring the stub's shape explicitly sidesteps that
 * inference rather than fighting it.
 */
type TestStub = {
  getCapabilities(): Promise<StackCapabilities>;
  getOwnerEntityId(): Promise<string>;
  reopen(
    owner: string,
  ): Promise<{ owner: string } | { error: string; expected?: string; actual?: string }>;
  createRecord(record: DeepReadonly<StackRecord>): Promise<StackRecord>;
  getRecord(id: string): Promise<StackRecord | null>;
  patchContent(
    id: string,
    patch: Record<string, unknown | null>,
    opts?: Record<string, unknown>,
  ): Promise<StackRecord>;
  deleteRecord(
    id: string,
    opts?: { purge?: boolean } & Record<string, unknown>,
  ): Promise<StackRecord | null>;
  queryRecords(query: DeepReadonly<AdapterQuery>): Promise<QueryResult>;
  queryReadable(
    query: DeepReadonly<AdapterQuery>,
    reach: DeepReadonly<Reach>,
  ): Promise<QueryResult>;
  getVersions(id: string): Promise<RecordVersion[]>;
  getJournal(id: string): Promise<RecordJournalEntry[]>;
  importRecord(
    record: DeepReadonly<StackRecord>,
    history: DeepReadonly<RecordHistory>,
  ): Promise<StackRecord>;
  editAssociations(
    id: string,
    edits: AssociationEdit[],
    opts?: Record<string, unknown>,
  ): Promise<StackRecord>;
  setAssociations(
    id: string,
    associations: DataAssociation[],
    opts?: Record<string, unknown>,
  ): Promise<StackRecord>;
  setUnlisted(id: string, unlisted: boolean, opts?: Record<string, unknown>): Promise<StackRecord>;
  commitMigration(
    id: string,
    toTypeId: string,
    content: Record<string, unknown>,
    opts?: Record<string, unknown>,
  ): Promise<StackRecord>;
  saveType(type: StackType): Promise<void>;
};

const getStub = (): TestStub => {
  const id = env.TEST_DO.idFromName(`do-${Math.random().toString(36).slice(2)}`);
  return env.TEST_DO.get(id) as unknown as TestStub;
};

const NOTE_TYPE_V1 = 'com.example.test/note@1';

const makeRecord = (overrides: Partial<StackRecord> = {}): StackRecord => ({
  id: `rec-${Math.random().toString(36).slice(2)}`,
  typeId: NOTE_TYPE_V1,
  createdAt: new Date(),
  updatedAt: new Date(),
  content: { text: 'Hello world' },
  version: 1,
  ...overrides,
});

describe('construction', () => {
  test('declares capabilities matching record-adapter-sqlite', async () => {
    const stub = getStub();
    const capabilities = await stub.getCapabilities();
    expect(capabilities).toEqual({
      filter: {
        content: 'path',
        contentPresent: true,
        contentByType: true,
        search: true,
      },
      sort: {
        fields: ['createdAt', 'updatedAt', 'version'],
        contentField: true,
        contentFieldByType: true,
      },
      limits: {
        attachmentBytes: null,
        contentBytes: null,
      },
    });
  });

  test('sets ownerEntityId from open() options', async () => {
    const stub = getStub();
    expect(await stub.getOwnerEntityId()).toBe('entity-test');
  });

  test('re-opening with the same plain-string owner succeeds', async () => {
    expect(await getStub().reopen('entity-test')).toEqual({ owner: 'entity-test' });
  });

  test('re-opening with a different plain-string owner throws OwnerMismatchError', async () => {
    expect(await getStub().reopen('entity-other')).toEqual({
      error: 'OwnerMismatchError',
      expected: 'entity-other',
      actual: 'entity-test',
    });
  });

  test('a lazy owner provider is not called when the storage already has a config', async () => {
    expect(await getStub().reopen('lazy:unused')).toEqual({ owner: 'entity-test' });
  });
});

describe('records — CRUD', () => {
  test('createRecord and getRecord roundtrip, with Date fields intact across the RPC boundary', async () => {
    const stub = getStub();
    const record = makeRecord({ content: { text: 'Hello' } });
    await stub.createRecord(record);
    const retrieved = await stub.getRecord(record.id);
    expect(retrieved?.id).toBe(record.id);
    expect(retrieved?.content).toEqual({ text: 'Hello' });
    expect(retrieved?.createdAt).toBeInstanceOf(Date);
    expect(retrieved?.updatedAt).toBeInstanceOf(Date);
  });

  test('getRecord returns null for unknown id', async () => {
    const stub = getStub();
    expect(await stub.getRecord('nonexistent')).toBeNull();
  });

  test('createRecord throws StackConflictError on a duplicate id (unique constraint mapping)', async () => {
    const stub = getStub();
    const record = makeRecord();
    await stub.createRecord(record);
    const err = await stub
      .createRecord({ ...record, content: { text: 'second' } })
      .catch((e: unknown) => e);
    expect((err as { code?: string }).code).toBe('conflict');
  });

  test('patchContent changes content and bumps version', async () => {
    const stub = getStub();
    const record = makeRecord();
    await stub.createRecord(record);
    const updated = await stub.patchContent(record.id, { text: 'Updated' });
    expect(updated.content).toEqual({ text: 'Updated' });
    expect(updated.version).toBe(2);
  });

  test('purging deleteRecord removes the record entirely', async () => {
    const stub = getStub();
    const record = makeRecord();
    await stub.createRecord(record);
    await stub.deleteRecord(record.id, { purge: true });
    expect(await stub.getRecord(record.id)).toBeNull();
  });
});

describe('ifVersion / transactional rollback', () => {
  test('patchContent throws StackVersionConflictError and changes nothing when stale', async () => {
    const stub = getStub();
    const record = await stub.createRecord(makeRecord());
    await stub.patchContent(record.id, { text: 'first' }); // -> v2

    const err = await stub
      .patchContent(record.id, { text: 'second' }, { ifVersion: 1 })
      .catch((e: unknown) => e);
    expect(
      (
        err as {
          code?: string;
          recordId?: string;
          expectedVersion?: number;
          actualVersion?: number;
        }
      ).code,
    ).toBe('version_conflict');
    expect((err as { recordId?: string }).recordId).toBe(record.id);
    expect((err as { expectedVersion?: number }).expectedVersion).toBe(1);
    expect((err as { actualVersion?: number }).actualVersion).toBe(2);

    const current = await stub.getRecord(record.id);
    expect(current?.version).toBe(2);
    expect(current?.content).toEqual({ text: 'first' });
  });

  /**
   * Guards the FTS index against a rejected patch, but note what it does
   * NOT prove: patchContent validates ifVersion *before* opening
   * exec.transaction(), so this case throws ahead of the first write and
   * passes even if transaction() provides no atomicity at all. Rollback
   * itself is covered by the mid-transaction-failure test above, which
   * reaches a failure inside the callback.
   */
  /**
   * The rollback test with a failure that actually occurs *inside* the
   * transaction callback. patchContent's ifVersion check runs before
   * exec.transaction() is ever entered, so a stale-version patch throws
   * before the first write and proves nothing about atomicity.
   *
   * deleteRecord({ snapshot, ifVersion }) is the shape that does
   * reach it: unlike patchContent, a soft delete has no
   * pre-transaction ifVersion check of its own — it goes straight
   * into exec.transaction(), where snapshotBeforeMutation() writes a real
   * row into `versions` and versionedUpdate()'s CAS then fails on the
   * stale ifVersion and throws — both inside the same transaction
   * callback. (An association write cannot stand in for this: it never
   * snapshots, so it touches no `versions` row — see
   * docs/spec/versioning.md § Version history.) If transactionSync() did not roll back, that orphan version
   * row would survive a mutation that reported failure.
   */
  test('a mid-transaction failure rolls back writes already made in the same transaction', async () => {
    const stub = getStub();
    const record = makeRecord();
    await stub.createRecord(record);
    expect(await stub.getVersions(record.id)).toEqual([]);

    const snapshot = {
      version: 1,
      typeId: record.typeId,
      content: record.content,
      updatedAt: new Date(),
    };

    // snapshotBeforeMutation writes a versions row, then versionedUpdate's
    // CAS rejects the stale ifVersion and throws inside the transaction.
    const err = await stub
      .deleteRecord(record.id, { snapshot, ifVersion: 999 })
      .catch((e: unknown) => e);
    expect((err as { code?: string }).code).toBe('version_conflict');

    // The versions row written before the throw must not have survived.
    expect(await stub.getVersions(record.id)).toEqual([]);
    const after = await stub.getRecord(record.id);
    expect(after?.version).toBe(1);
    expect(after?.deletedAt).toBeUndefined();
  });

  test('a rejected patchContent leaves the FTS index consistent with stored content', async () => {
    const stub = getStub();
    const record = await stub.createRecord(
      makeRecord({ content: { text: 'searchable original' } }),
    );
    await stub
      .patchContent(record.id, { text: 'rejected update' }, { ifVersion: 999 })
      .catch(() => {});

    const stillFindsOriginal = await stub.queryRecords(
      resolveQuery({ filter: { search: 'original' } }),
    );
    expect(stillFindsOriginal.records.map((r) => r.id)).toEqual([record.id]);
    const doesNotFindRejected = await stub.queryRecords(
      resolveQuery({ filter: { search: 'rejected' } }),
    );
    expect(doesNotFindRejected.records).toEqual([]);
  });
});

describe('records — queries', () => {
  test('filters by content field', async () => {
    const stub = getStub();
    await stub.createRecord(makeRecord({ id: 'r1', content: { text: 'alpha', priority: 1 } }));
    await stub.createRecord(makeRecord({ id: 'r2', content: { text: 'beta', priority: 2 } }));
    const result = await stub.queryRecords(resolveQuery({ filter: { content: { priority: 1 } } }));
    expect(result.records.map((r) => r.id)).toEqual(['r1']);
  });

  // json_each / json_array traversal against the real DO SQLite build,
  // which is where an engine difference would show up rather than in
  // sqlite-shared's own tests.
  test('filters by a nested content path, through an array of objects', async () => {
    const stub = getStub();
    await stub.createRecord(
      makeRecord({
        id: 'r1',
        content: { text: 'ada', emails: [{ value: 'ada@example.com', label: 'home' }] },
      }),
    );
    await stub.createRecord(
      makeRecord({
        id: 'r2',
        content: { text: 'grace', emails: [{ value: 'grace@example.com', label: 'home' }] },
      }),
    );
    const result = await stub.queryRecords(
      resolveQuery({
        filter: { content: { 'emails.value': 'grace@example.com' } },
      }),
    );
    expect(result.records.map((r) => r.id)).toEqual(['r2']);
  });

  test('a nested path reaching no value matches a null filter', async () => {
    const stub = getStub();
    await stub.createRecord(makeRecord({ id: 'r1', content: { text: 'no address' } }));
    await stub.createRecord(
      makeRecord({ id: 'r2', content: { text: 'has one', address: { city: 'Porto' } } }),
    );
    const result = await stub.queryRecords(
      resolveQuery({ filter: { content: { 'address.city': null } } }),
    );
    expect(result.records.map((r) => r.id)).toEqual(['r1']);
  });

  // This build is where a difference in SQLite's limits would surface. The
  // longest legal path has to execute, not merely be accepted.
  test('a path at the segment cap executes; one past it is refused', async () => {
    const stub = getStub();
    await stub.createRecord(makeRecord({ id: 'r1', content: { text: 'shallow' } }));
    const deepest = Array.from({ length: 33 }, (_, i) => `s${i}`).join('.');

    const miss = await stub.queryRecords(resolveQuery({ filter: { content: { [deepest]: 'x' } } }));
    expect(miss.records).toEqual([]);
    const absent = await stub.queryRecords(
      resolveQuery({ filter: { content: { [deepest]: null } } }),
    );
    expect(absent.records.map((r) => r.id)).toEqual(['r1']);
    const err = await stub
      .queryRecords(resolveQuery({ filter: { content: { [`${deepest}.s33`]: 'x' } } }))
      .catch((e: unknown) => e);
    expect((err as { code?: string }).code).toBe('bad_request');
  });

  test('a scalar filter value never matches an object at the path', async () => {
    const stub = getStub();
    await stub.createRecord(makeRecord({ id: 'r1', content: { text: 'a', a: { b: { k: 'v' } } } }));

    const result = await stub.queryRecords(
      resolveQuery({ filter: { content: { 'a.b': '{"k":"v"}' } } }),
    );
    expect(result.records).toEqual([]);
  });

  test('full-text search (FTS5)', async () => {
    const stub = getStub();
    await stub.createRecord(makeRecord({ id: 'r1', content: { text: 'SQLite is great' } }));
    await stub.createRecord(makeRecord({ id: 'r2', content: { text: 'Postgres is also great' } }));
    const result = await stub.queryRecords(resolveQuery({ filter: { search: 'SQLite' } }));
    expect(result.records.map((r) => r.id)).toEqual(['r1']);
  });

  test('cursor pagination returns correct pages', async () => {
    const stub = getStub();
    for (let i = 0; i < 5; i++) {
      await stub.createRecord(
        makeRecord({ id: `r${i}`, createdAt: new Date(Date.now() + i * 1000) }),
      );
    }
    const page1 = await stub.queryRecords(
      resolveQuery({
        sort: { field: 'createdAt', direction: 'asc' },
        limit: 3,
      }),
    );
    expect(page1.records.length).toBe(3);
    expect(page1.cursor).not.toBeNull();

    const page2 = await stub.queryRecords(
      resolveQuery({
        sort: { field: 'createdAt', direction: 'asc' },
        limit: 3,
        cursor: page1.cursor!,
      }),
    );
    expect(page2.records.length).toBe(2);
    expect(page2.cursor).toBeNull();
  });

  test('malformed cursor throws StackBadRequestError', async () => {
    const stub = getStub();
    await stub.createRecord(makeRecord({ id: 'r1' }));
    const err = await stub
      .queryRecords(resolveQuery({ cursor: '!!!not-a-cursor!!!' }))
      .catch((e: unknown) => e);
    expect((err as { code?: string }).code).toBe('bad_request');
  });
});

// The sort index's ORDER BY carries a LEFT JOIN and a CASE-ranked
// partition term, and its keyset resumes across those partitions — all of
// it executed by this build rather than by node:sqlite.
describe('records — sorting by a content field', () => {
  const SORTED_TYPE = 'com.example.test/sorted@1';

  const withSortedType = async (stub: TestStub) => {
    await stub.saveType({
      id: SORTED_TYPE,
      baseId: 'com.example.test/sorted',
      version: 1,
      name: 'Sorted',
      schema: { title: { kind: 'string' }, priority: { kind: 'number' } },
      schemaHash: 'sorted-hash',
      createdAt: new Date(),
    });
  };

  test('orders by a content field, absent values last', async () => {
    const stub = getStub();
    await withSortedType(stub);
    await stub.createRecord(
      makeRecord({ id: 'r1', typeId: SORTED_TYPE, content: { title: 'b', priority: 2 } }),
    );
    await stub.createRecord(
      makeRecord({ id: 'r2', typeId: SORTED_TYPE, content: { title: 'a', priority: 1 } }),
    );
    await stub.createRecord(
      makeRecord({ id: 'r3', typeId: SORTED_TYPE, content: { title: 'none' } }),
    );

    const asc = await stub.queryRecords(
      resolveQuery({ sort: { contentField: 'priority', direction: 'asc' } }),
    );
    expect(asc.records.map((r) => r.id)).toEqual(['r2', 'r1', 'r3']);
    const desc = await stub.queryRecords(
      resolveQuery({ sort: { contentField: 'priority', direction: 'desc' } }),
    );
    expect(desc.records.map((r) => r.id)).toEqual(['r1', 'r2', 'r3']);
  });

  test('orders text by the folded key, and pages across the partitions', async () => {
    const stub = getStub();
    await withSortedType(stub);
    await stub.createRecord(
      makeRecord({ id: 'r1', typeId: SORTED_TYPE, content: { title: 'Zebra' } }),
    );
    await stub.createRecord(
      makeRecord({ id: 'r2', typeId: SORTED_TYPE, content: { title: 'apple' } }),
    );
    await stub.createRecord(makeRecord({ id: 'r3', typeId: SORTED_TYPE, content: {} }));

    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      const page: QueryResult = await stub.queryRecords(
        resolveQuery({
          sort: { contentField: 'title', direction: 'asc' },
          limit: 1,
          ...(cursor && { cursor }),
        }),
      );
      ids.push(...page.records.map((r) => r.id));
      cursor = page.cursor ?? undefined;
    } while (cursor);

    expect(ids).toEqual(['r2', 'r1', 'r3']);
  });
});

describe('associations', () => {
  test('an add puts a tag on the record, a remove takes it off, neither bumps version', async () => {
    const stub = getStub();
    const record = makeRecord();
    await stub.createRecord(record);
    await stub.editAssociations(record.id, [
      { op: 'add', association: { kind: 'tag', label: 'starred' } },
    ]);
    const withTag = await stub.getRecord(record.id);
    expect(withTag?.associations?.some((a) => a.kind === 'tag' && a.label === 'starred')).toBe(
      true,
    );
    expect(withTag?.version).toBe(1);

    await stub.editAssociations(record.id, [
      { op: 'remove', association: { kind: 'tag', label: 'starred' } },
    ]);
    const withoutTag = await stub.getRecord(record.id);
    expect(withoutTag?.associations).toBeUndefined();
    expect(withoutTag?.version).toBe(1);
  });

  test('editing a nonexistent record throws StackNotFoundError (FK constraint mapping) instead of creating an orphan row', async () => {
    const stub = getStub();
    const err = await stub
      .editAssociations('nonexistent', [
        { op: 'add', association: { kind: 'tag', label: 'starred' } },
      ])
      .catch((e: unknown) => e);
    expect((err as { code?: string }).code).toBe('not_found');
  });

  // The transaction must roll back here, or Stack's retry re-checks a set
  // that half of a refused write already moved.
  test('a stale expectSet is refused inside the transaction and changes nothing', async () => {
    const stub = getStub();
    const record = makeRecord();
    await stub.createRecord(record);
    const a = { kind: 'tag' as const, label: 'a' };
    const b = { kind: 'tag' as const, label: 'b' };
    await stub.setAssociations(record.id, [a]);

    const err = await stub
      .setAssociations(record.id, [b], { expectSet: [b] })
      .catch((e: unknown) => e);
    expect((err as Error).message).toMatch(/changed since it was read/);
    expect((await stub.getRecord(record.id))?.associations).toEqual([a]);

    const held = await stub.setAssociations(record.id, [b], { expectSet: [a] });
    expect(held.associations).toEqual([b]);
  });

  // Both write paths: a records-column UPDATE and an element-table write.
  test('an aspect write refuses a soft-deleted record as a conflict and changes nothing', async () => {
    const stub = getStub();
    const record = makeRecord();
    await stub.createRecord(record);
    await stub.deleteRecord(record.id);
    const before = await stub.getRecord(record.id);

    for (const write of [
      () => stub.setUnlisted(record.id, true),
      () => stub.setAssociations(record.id, [{ kind: 'tag', label: 'a' }]),
    ]) {
      const err = await write().catch((e: unknown) => e);
      expect((err as { code?: string }).code).toBe('conflict');
      expect((err as Error).message).toMatch(/soft-deleted/);
    }
    expect(await stub.getRecord(record.id)).toEqual(before);
  });
});

describe('commitMigration', () => {
  test('changes typeId and content together, and bumps version', async () => {
    const stub = getStub();
    const record = makeRecord({ typeId: NOTE_TYPE_V1 });
    await stub.createRecord(record);

    const migrated = await stub.commitMigration(record.id, 'com.example.test/note@2', {
      text: 'Hello world',
      pinned: false,
    });
    expect(migrated.typeId).toBe('com.example.test/note@2');
    expect(migrated.content).toEqual({ text: 'Hello world', pinned: false });
    expect(migrated.version).toBe(2);
  });
});

// A reach is sized by the requester's grants and rosters, and this engine
// caps a statement at 100 bound parameters, so a reach binds each of its
// lists as one. See docs/spec/adapters.md § Statement size.
test('queryReadable answers a reach far past the parameter cap', async () => {
  const stub = getStub();
  const shared = makeRecord({
    permissions: [
      {
        kind: 'permission',
        label: 'read',
        grantee: { kind: 'group', groupId: 'g42', role: 'member' },
      },
    ],
  });
  await stub.createRecord(shared);
  await stub.createRecord(makeRecord());

  const groups = Array.from({ length: 60 }, (_, i) => `g${i}`);
  const result = await stub.queryReadable(resolveQuery({}), {
    fence: Array.from({ length: 150 }, (_, i) =>
      i === 0 ? 'com.example.test/note' : `com.example/t${i}`,
    ),
    within: {
      baseIds: [],
      permissions: groups.map((groupId) => [
        {
          kind: 'permission',
          label: 'read',
          grantee: { kind: 'group', groupId, role: 'member' },
        },
      ]),
    },
  });
  expect(result.records.map((r) => r.id)).toEqual([shared.id]);
});

test('a family filter far past the parameter cap', async () => {
  const stub = getStub();
  const note = makeRecord();
  await stub.createRecord(note);
  await stub.createRecord(makeRecord({ typeId: 'com.example.test/notes@1' }));
  const baseId = Array.from({ length: 150 }, (_, i) =>
    i === 0 ? 'com.example.test/note' : `com.example/t${i}`,
  );
  const result = await stub.queryRecords(resolveQuery({ filter: { baseId } }));
  expect(result.records.map((r) => r.id)).toEqual([note.id]);
});

test('a tag filter far past the parameter cap', async () => {
  const stub = getStub();
  const labels = Array.from({ length: 120 }, (_, i) => `tag-${i}`);
  const tagged = makeRecord({ associations: labels.map((label) => ({ kind: 'tag', label })) });
  await stub.createRecord(tagged);
  await stub.createRecord(makeRecord({ associations: [{ kind: 'tag', label: 'tag-0' }] }));
  const result = await stub.queryRecords(resolveQuery({ filter: { tags: labels } }));
  expect(result.records.map((r) => r.id)).toEqual([tagged.id]);
});

// A per-Type shape carries no count, so it has to hold on the engine with
// the tightest statement limits, far past any count a statement could have
// afforded. See docs/spec/adapters.md § Statement size.
describe('per-Type keys far past the statement limits', () => {
  const KEYS = 200;
  const typeIds = (count: number) =>
    Array.from({ length: count }, (_, i) => (i === 0 ? NOTE_TYPE_V1 : `com.example/t${i}@1`));

  test('filter.contentByType', async () => {
    const stub = getStub();
    await stub.createRecord(makeRecord({ id: 'r1', content: { text: 'a', meta: { n: 1 } } }));
    await stub.createRecord(makeRecord({ id: 'r2', content: { text: 'b', meta: { n: 2 } } }));
    const contentByType = Object.fromEntries(
      typeIds(KEYS).map((typeId) => [
        typeId,
        { content: { 'meta.n': 1, 'meta.missing': null }, contentPresent: ['text'] },
      ]),
    );
    const result = await stub.queryRecords(resolveQuery({ filter: { contentByType } }));
    expect(result.records.map((r) => r.id)).toEqual(['r1']);
  });

  test('sort.contentFieldByType', async () => {
    const stub = getStub();
    const other = 'com.example/t1@1';
    await stub.saveType({
      id: NOTE_TYPE_V1,
      baseId: 'com.example.test/note',
      version: 1,
      name: 'Note',
      schema: { text: { kind: 'string' }, n: { kind: 'number' } },
      schemaHash: 'note-hash',
      createdAt: new Date(),
    });
    await stub.createRecord(makeRecord({ id: 'r1', content: { text: 'a', n: 3 } }));
    await stub.createRecord(makeRecord({ id: 'r2', content: { text: 'b', n: 1 } }));
    await stub.createRecord(makeRecord({ id: 'r3', typeId: other, content: { text: 'c' } }));
    await stub.createRecord(makeRecord({ id: 'r4', content: { text: 'd' } }));
    const contentFieldByType = Object.fromEntries(
      typeIds(KEYS).map((typeId, i) => [typeId, i % 2 === 0 ? { field: 'n' } : { value: 2 }]),
    );
    const result = await stub.queryRecords(
      resolveQuery({
        sort: { contentFieldByType, direction: 'asc' },
        limit: 2,
      }),
    );
    expect(result.records.map((r) => r.id)).toEqual(['r2', 'r3']);
    const rest = await stub.queryRecords(
      resolveQuery({
        sort: { contentFieldByType, direction: 'asc' },
        cursor: result.cursor!,
      }),
    );
    expect(rest.records.map((r) => r.id)).toEqual(['r1', 'r4']);
  });
});

// Nothing caps how many keys filter.content holds, so neither they nor their
// paths can cost statement text or a parameter each. See
// docs/spec/adapters.md § Statement size.
test('content conditions far past the statement limits execute', async () => {
  const stub = getStub();
  await stub.createRecord(makeRecord({ id: 'r1', content: { text: 'a', n: 1 } }));
  await stub.createRecord(makeRecord({ id: 'r2', content: { text: 'b', n: 2 } }));
  const prefix = Array.from({ length: 32 }, (_, i) => `s${i}`).join('.');
  const content = Object.fromEntries(
    Array.from({ length: 8 }, (_, i) => [`${prefix}.k${i}`, null] as [string, unknown]),
  );
  content.n = 1;
  const result = await stub.queryRecords(resolveQuery({ filter: { content } }));
  expect(result.records.map((r) => r.id)).toEqual(['r1']);
});

// importRecord() runs inside transactionSync() like every other write here,
// so a refused import leaves nothing behind. See docs/spec/portability.md
// § Writing history.
describe('importRecord', () => {
  test('writes the record and its history as recorded', async () => {
    const stub = getStub();
    const record = makeRecord({ version: 2, createdBy: { subjectId: 'did:key:author' } });
    const versions = [
      { version: 1, typeId: record.typeId, content: { text: 'v1' }, updatedAt: new Date(0) },
    ];
    const journal: RecordJournalEntry[] = [
      {
        seq: 1,
        at: new Date(0),
        kind: 'created',
        ops: ['create'],
        version: 1,
        typeId: record.typeId,
      },
      {
        seq: 2,
        at: new Date(1),
        kind: 'changed',
        ops: ['patch'],
        version: 2,
        typeId: record.typeId,
      },
    ];
    await stub.importRecord(record, { versions, journal });
    expect(await stub.getRecord(record.id)).toEqual(record);
    expect(await stub.getVersions(record.id)).toEqual(versions);
    expect(await stub.getJournal(record.id)).toEqual(journal);
  });

  // Two snapshots at one version are outside the contract; they are here
  // only to make the engine fail after the record row is written.
  test('an import that fails part-way leaves no row behind', async () => {
    const stub = getStub();
    const record = makeRecord({ version: 2 });
    const v = { version: 1, typeId: record.typeId, content: {}, updatedAt: new Date(0) };
    const err = await stub
      .importRecord(record, { versions: [v, v], journal: [] })
      .catch((e: unknown) => e);
    expect((err as { code?: string }).code).toBe('conflict');
    expect(await stub.getRecord(record.id)).toBeNull();
  });
});
