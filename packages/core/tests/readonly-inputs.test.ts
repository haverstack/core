import { describe, test, expect, expectTypeOf, beforeEach } from 'vitest';
import type * as core from '../src/index.js';
import { Stack } from '../src/stack/stack.js';
import { IncapableMemoryAdapter, MemoryAdapter } from '../src/testing.js';
import { typeHandle } from '../src/type-handle.js';
import { copy } from '../src/copy.js';
import type { ContentOf, StoredContentOf } from '../src/type-handle.js';
import type { Stack as StackType } from '../src/stack/stack.js';
import type { ScopedStack } from '../src/scoped-stack/scoped-stack.js';
import type { StackClient } from '../src/stack/client.js';
import type { Collection } from '../src/collection.js';
import type { ReadonlyRejecters } from '../src/testing.js';
import type { AppManifest } from '../src/install.js';
import type {
  ChangeKind,
  GrantAction,
  GrantContent,
  InstallContent,
  DeepReadonly,
  StackBlobAdapter,
  StackRecord,
  StackRecordAdapter,
  TypeGrant,
  TypeSchema,
} from '../src/types/index.js';

// A parameter at the public API or the adapter contract takes its value as
// DeepReadonly, so a literal written `as const` is accepted wherever a list is
// taken. Each case compiles under `pnpm run typecheck`, and runs. See
// docs/spec.md § Readonly inputs.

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

describe('every boundary method accepts readonly arguments', () => {
  test('the app-facing API', () => {
    expectTypeOf<ReadonlyRejecters<typeof core>>().toEqualTypeOf<never>();
    expectTypeOf<ReadonlyRejecters<StackClient>>().toEqualTypeOf<never>();
    expectTypeOf<ReadonlyRejecters<StackType>>().toEqualTypeOf<never>();
    expectTypeOf<ReadonlyRejecters<ScopedStack>>().toEqualTypeOf<never>();
    expectTypeOf<
      ReadonlyRejecters<Collection<{ title: string; tags?: string[] }>>
    >().toEqualTypeOf<never>();
  });

  test('the adapter contract', () => {
    expectTypeOf<ReadonlyRejecters<StackRecordAdapter>>().toEqualTypeOf<never>();
    expectTypeOf<ReadonlyRejecters<StackBlobAdapter>>().toEqualTypeOf<never>();
    expectTypeOf<ReadonlyRejecters<MemoryAdapter>>().toEqualTypeOf<never>();
    expectTypeOf<ReadonlyRejecters<IncapableMemoryAdapter>>().toEqualTypeOf<never>();
  });

  test('ReadonlyRejecters names a method whose object parameter is not DeepReadonly', () => {
    type Probe = {
      list(ids: string[]): void;
      options(opts: { limit: number }): void;
      accepts(ids: DeepReadonly<string[]>, opts: DeepReadonly<{ limit: number }>, n: number): void;
    };
    expectTypeOf<ReadonlyRejecters<Probe>>().toEqualTypeOf<'list' | 'options'>();
  });
});

describe('a named shape is defined once, with mutable lists', () => {
  test('a grant, a manifest request and typed content', () => {
    expectTypeOf<TypeGrant['actions']>().toEqualTypeOf<GrantAction[]>();
    expectTypeOf<GrantContent['actions']>().toEqualTypeOf<GrantAction[]>();
    expectTypeOf<AppManifest['requests'][number]['actions']>().toEqualTypeOf<GrantAction[]>();
    expectTypeOf<InstallContent['requests'][number]['actions']>().toEqualTypeOf<GrantAction[]>();
    expectTypeOf<ContentOf<typeof Book.schema>['shelves']>().toEqualTypeOf<string[] | undefined>();
    expectTypeOf<StoredContentOf<typeof Book.schema>['shelves']>().toEqualTypeOf<
      string[] | undefined
    >();
  });
});

describe("Stack's type cache copies what crosses it", () => {
  test('a schema changed after defineType() does not change the stored type', async () => {
    const schema: TypeSchema = { title: { kind: 'string', required: true } };
    await stack.defineType({ id: 'com.example.reading/note@1', name: 'Note', schema });
    schema.title = { kind: 'number', required: true };
    expect((await stack.getType('com.example.reading/note@1'))!.schema.title.kind).toBe('string');
  });

  test('what getType() and listTypes() return is a copy', async () => {
    (await stack.getType(Book.id))!.schema.title = { kind: 'number' };
    (await stack.listTypes()).find((t) => t.id === Book.id)!.name = 'changed';
    const type = (await stack.getType(Book.id))!;
    expect(type.schema.title.kind).toBe('string');
    expect(type.name).toBe('Book');
  });
});

test('a subscription keeps its own copy of the filter it was handed', async () => {
  const kinds: ChangeKind[] = ['created'];
  const seen: string[] = [];
  stack.subscribe((change) => seen.push(change.kind), { filter: { kinds } });
  kinds.push('changed');
  await stack.patchContent(book.id, { title: 'Dune Messiah' });
  await stack.create(Book.id, { title: 'Emma' });
  expect(seen).toEqual(['created']);
});

test('copy() returns an owned copy of a readonly value, typed from its argument', () => {
  const handed: DeepReadonly<StackRecord> = book;
  const owned = copy(handed);
  expectTypeOf(owned).toMatchTypeOf<StackRecord>();
  expect(owned).toEqual(book);
  expect(owned).not.toBe(book);
});

test('DeepReadonly keeps tuples, dates and byte arrays as they are', () => {
  expectTypeOf<DeepReadonly<[string, number[]]>>().toEqualTypeOf<
    readonly [string, readonly number[]]
  >();
  expectTypeOf<DeepReadonly<{ at: Date; bytes: Uint8Array }>>().toEqualTypeOf<{
    readonly at: Date;
    readonly bytes: Uint8Array;
  }>();
});
