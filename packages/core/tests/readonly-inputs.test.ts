import { describe, test, expect, expectTypeOf, beforeEach } from 'vitest';
import { Stack } from '../src/stack/stack.js';
import { MemoryAdapter } from '../src/testing.js';
import { typeHandle } from '../src/type-handle.js';
import type { ContentOf, StoredContentOf, TypeHandle } from '../src/type-handle.js';
import { own } from '../src/own.js';
import type { StackClient } from '../src/stack/client.js';
import type { AppManifest, InstallPlan } from '../src/install.js';
import type {
  GrantAction,
  GrantContent,
  InstallContent,
  ChangeKind,
  DataAssociation,
  DeepReadonly,
  RecordChange,
  StackRecord,
  TypeGrant,
} from '../src/types/index.js';

// Every list a parameter borrows is readonly, so a literal written `as const`
// is accepted wherever a list is taken; what a store holds and a call returns
// is owned, and mutable. Each case compiles under `pnpm run typecheck`, and
// runs.

const OWNER = 'did:key:owner';
const APP_DID = 'did:key:app';
const FRIEND = 'did:key:friend';

const Book = typeHandle({
  id: 'com.example.reading/book@1',
  name: 'Book',
  schema: {
    title: { kind: 'string', required: true },
    shelves: { kind: 'array', items: { kind: 'string' } },
  },
});

let stack: Stack;
let book: StackRecord;

beforeEach(async () => {
  stack = await Stack.open(await MemoryAdapter.open({ ownerEntityId: OWNER }));
  await stack.defineType(Book);
  book = await stack.create(Book.id, { title: 'Dune' });
});

const tags = [
  { kind: 'tag', label: 'scifi' },
  { kind: 'tag', label: 'classic' },
] as const;
const readers = [
  { kind: 'permission', label: 'read', grantee: { kind: 'entity', entityId: FRIEND } },
] as const;
const actions = ['create', 'read-own'] as const;

describe('a readonly literal is accepted', () => {
  test("by create()'s associations and permissions", async () => {
    const record = await stack.create(
      Book.id,
      { title: 'Hyperion' },
      { associations: tags, permissions: readers },
    );
    expect(record.associations).toEqual(tags);
    expect(record.permissions).toEqual(readers);
  });

  test('by a collection create', async () => {
    const record = await stack
      .collection(Book)
      .create({ title: 'Hyperion' }, { associations: tags, permissions: readers });
    expect(record.associations).toEqual(tags);
  });

  test("by a collection's typed content", async () => {
    const books = stack.collection(Book);
    const record = await books.create({ title: 'Hyperion', shelves: ['sf', 'owned'] as const });
    expect(record.content.shelves).toEqual(['sf', 'owned']);
    const patched = await books.patchContent(record.id, { shelves: ['read'] as const });
    expect(patched.content.shelves).toEqual(['read']);
  });

  test('by editAssociations() and setAssociations()', async () => {
    const edits = [{ op: 'add', association: tags[0] }] as const;
    expect((await stack.editAssociations(book.id, edits)).associations).toEqual([tags[0]]);
    expect((await stack.setAssociations(book.id, tags)).associations).toEqual(tags);
    const books = stack.collection(Book);
    expect((await books.editAssociations(book.id, edits)).associations).toEqual(tags);
    expect((await books.setAssociations(book.id, [tags[1]] as const)).associations).toEqual([
      tags[1],
    ]);
  });

  test('by editAccess() and setAccess()', async () => {
    const edits = [{ op: 'add', association: readers[0] }] as const;
    expect((await stack.editAccess(book.id, edits)).permissions).toEqual(readers);
    expect((await stack.setAccess(book.id, [] as const)).permissions).toBeUndefined();
    const books = stack.collection(Book);
    expect((await books.editAccess(book.id, edits)).permissions).toEqual(readers);
    expect((await books.setAccess(book.id, readers)).permissions).toEqual(readers);
  });

  test('by grantType() and revokeType()', async () => {
    const grantee = { kind: 'entity', entityId: FRIEND } as const;
    const grant = await stack.grantType('com.example.reading/book', { actions, grantee });
    expect(grant.content.actions).toEqual(actions);
    expect(await stack.revokeType('com.example.reading/book', { actions, grantee })).toHaveLength(
      1,
    );
  });

  test("by a manifest's types and requests", async () => {
    const manifest = {
      appId: 'com.example.reading',
      name: 'Reading',
      types: [Book] as const,
      requests: [{ baseId: 'com.example.reading/book', actions }] as const,
    } satisfies DeepReadonly<AppManifest>;
    const plan = await stack.planInstall(manifest, { did: APP_DID });
    const install = await stack.installApp(manifest, {
      did: APP_DID,
      fingerprint: plan.fingerprint,
    });
    expect(install.content.requests).toEqual([{ baseId: 'com.example.reading/book', actions }]);
  });

  test("by a query's filter", async () => {
    await stack.setAssociations(book.id, tags);
    const page = await stack.query({
      filter: {
        typeId: [Book.id] as const,
        baseId: ['com.example.reading/book'] as const,
        tags: ['scifi', 'classic'] as const,
      },
    });
    expect(page.records.map((r) => r.id)).toEqual([book.id]);
    const books = await stack.collection(Book).query({
      filter: { contentPresent: ['title'] as const, tags: ['scifi'] as const },
    });
    expect(books.records.map((r) => r.id)).toEqual([book.id]);
  });

  test("by a subscription's kinds", async () => {
    const seen: string[] = [];
    const unsubscribe = await stack.subscribe((c) => seen.push(c.kind), {
      filter: { kinds: ['removed'] as const, typeId: [Book.id] as const },
    });
    await stack.patchContent(book.id, { title: 'Dune Messiah' });
    await stack.delete(book.id);
    unsubscribe();
    expect(seen).toEqual(['removed']);
  });
});

describe('a named shape is defined once, plain', () => {
  test('a grant, a manifest request and typed content hold mutable lists', () => {
    expectTypeOf<TypeGrant['actions']>().toEqualTypeOf<GrantAction[]>();
    expectTypeOf<GrantContent['actions']>().toEqualTypeOf<GrantAction[]>();
    expectTypeOf<AppManifest['requests'][number]['actions']>().toEqualTypeOf<GrantAction[]>();
    expectTypeOf<InstallContent['requests'][number]['actions']>().toEqualTypeOf<GrantAction[]>();
    expectTypeOf<InstallPlan['requestsAdded'][number]['actions']>().toEqualTypeOf<GrantAction[]>();
    expectTypeOf<ContentOf<typeof Book.schema>['shelves']>().toEqualTypeOf<string[] | undefined>();
    expectTypeOf<StoredContentOf<typeof Book.schema>['shelves']>().toEqualTypeOf<
      string[] | undefined
    >();
  });

  test('a parameter borrows it readonly', () => {
    expectTypeOf<Parameters<typeof stack.grantType>[1]>().toEqualTypeOf<DeepReadonly<TypeGrant>>();
    expectTypeOf<Parameters<typeof stack.planInstall>[0]>().toEqualTypeOf<
      DeepReadonly<AppManifest>
    >();
  });
});

describe('taking ownership', () => {
  test('a store keeps its own copy of the content a patch hands it', async () => {
    const shelves = ['to-read'];
    await stack.patchContent(book.id, { shelves });
    shelves.push('changed');
    expect((await stack.get(book.id))!.content.shelves).toEqual(['to-read']);
  });

  test('a subscription matches against its own copy of the filter', async () => {
    const kinds: ChangeKind[] = ['removed'];
    const seen: string[] = [];
    const unsubscribe = await stack.subscribe((c) => seen.push(c.kind), {
      filter: { kinds },
      onError: () => {},
    });
    kinds.push('changed');
    await stack.patchContent(book.id, { title: 'Dune Messiah' });
    await stack.delete(book.id);
    unsubscribe();
    expect(seen).toEqual(['removed']);
  });

  test('a store keeps its own copy of an association it is handed', async () => {
    const adapter = await MemoryAdapter.open({ ownerEntityId: OWNER });
    await adapter.createRecord({ ...book, associations: [] });
    const tag: DataAssociation = { kind: 'tag', label: 'scifi' };
    await adapter.editAssociations(book.id, [{ op: 'add', association: tag }]);
    tag.label = 'changed';
    expect((await adapter.getRecord(book.id))!.associations).toEqual([
      { kind: 'tag', label: 'scifi' },
    ]);
  });

  test('a store keeps its own copy of the record it is handed', async () => {
    const adapter = await MemoryAdapter.open({ ownerEntityId: OWNER });
    const tags = ['a'];
    const associations: DataAssociation[] = [{ kind: 'tag', label: 'read' }];
    const handed = {
      id: 'abcdefghjkmn',
      typeId: 'com.example.reading/book@1',
      createdAt: new Date(0),
      updatedAt: new Date(0),
      content: { tags },
      version: 1,
      associations,
    } satisfies DeepReadonly<StackRecord>;
    await adapter.createRecord(handed);
    tags.push('b');
    associations.push({ kind: 'tag', label: 'later' });
    const kept = await adapter.getRecord(handed.id);
    expect(kept!.content).toEqual({ tags: ['a'] });
    expect(kept!.associations).toEqual([{ kind: 'tag', label: 'read' }]);
  });

  test('own() copies arrays and plain objects and keeps every other value as it is', () => {
    const onError = () => {};
    const at = new Date(0);
    const bytes = new Uint8Array([1]);
    const lists = { ids: ['a'], nested: [{ ids: ['b'] }] };
    const kept = own<{ onError: () => void; at: Date; bytes: Uint8Array; lists: typeof lists }>({
      onError,
      at,
      bytes,
      lists,
    });
    expect(kept.onError).toBe(onError);
    expect(kept.at).toBe(at);
    expect(kept.bytes).toBe(bytes);
    expect(kept.lists).toEqual(lists);
    expect(kept.lists).not.toBe(lists);
    expect(kept.lists.nested[0]).not.toBe(lists.nested[0]);
  });

  test('a subscription handler borrows the change it is handed', () => {
    type Handler = Parameters<StackClient['subscribe']>[0];
    expectTypeOf<Parameters<Handler>[0]>().toEqualTypeOf<DeepReadonly<RecordChange>>();
  });

  test('a type handle is borrowed: it holds the schema it was given', () => {
    const schema = { title: { kind: 'string', required: true } } as const;
    const handle = typeHandle({ id: 'com.example.reading/note@1', name: 'Note', schema });
    expect(handle.schema).toBe(schema);
    expectTypeOf(handle).toEqualTypeOf<DeepReadonly<TypeHandle<typeof schema>>>();
  });

  test('DeepReadonly keeps tuples, dates and byte arrays as they are', () => {
    expectTypeOf<DeepReadonly<[string, number[]]>>().toEqualTypeOf<
      // eslint-disable-next-line no-restricted-syntax -- pins what DeepReadonly gives
      readonly [string, readonly number[]]
    >();
    expectTypeOf<DeepReadonly<{ at: Date; bytes: Uint8Array }>>().toEqualTypeOf<{
      readonly at: Date;
      readonly bytes: Uint8Array;
    }>();
  });
});
