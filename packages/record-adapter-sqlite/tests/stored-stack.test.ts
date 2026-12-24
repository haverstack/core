/**
 * Pins that a stack file already on disk opens with the code as it is now.
 * portable-format.test.ts holds a new store to the spec, so a schema and a
 * spec edited together agree with each other and not with any existing file;
 * this opens one. Every expected value is written out here, never computed.
 *
 * A failure means existing stacks would break: change the code, not the
 * fixture. See fixtures/stack-layout-1.ts for what it holds.
 */
import { test, expect, beforeEach, afterEach } from 'vitest';
import { copyFileSync, mkdtempSync, rmSync } from 'fs';
import { join, resolve } from 'path';
import { tmpdir } from 'os';
import { Stack } from '@haverstack/core';
import { combineAdapters } from '@haverstack/core/adapter';
import type { StackBlobAdapter } from '@haverstack/core/adapter';
import { NativeSQLiteRecordAdapter } from '../src/index.js';

const FIXTURE = resolve(__dirname, 'fixtures/stack-layout-1.db');

const NOTE_AT_1 = '1kdyyysm0001';
const ENTITY = '1ke1hbgm0001';
const GROUP = '1ke1hbgm0002';
const GRANT = '1ke1hbgm0003';
const EDITED = '1ke43r7m0001';
const SHARED = '1ke6p4ym0001';
const DELETED = '1ke98hnm0001';
const UNLISTED = '1kebtycm0001';

let dir: string;
let stack: Stack | undefined;

/** Opens the copy, as an app opens a stack it already has. */
async function openCopy(): Promise<Stack> {
  const record = await NativeSQLiteRecordAdapter.open({ path: join(dir, 'stack.db') });
  try {
    // The fixture holds no attachments, so nothing reaches the blob half.
    stack = await Stack.open(combineAdapters({ record, blob: {} as StackBlobAdapter }));
    return stack;
  } catch (err) {
    await record.close();
    throw err;
  }
}

async function closeCopy(): Promise<void> {
  await stack?.close();
  stack = undefined;
}

// A copy, because opening a store may write to it.
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'stored-stack-'));
  copyFileSync(FIXTURE, join(dir, 'stack.db'));
});

afterEach(async () => {
  await closeCopy();
  rmSync(dir, { recursive: true, force: true });
});

test('a stored record reads back whole, under its stored owner', async () => {
  const stack = await openCopy();

  expect(stack.ownerEntityId).toBe('did:key:owner');
  expect(await stack.get(EDITED)).toEqual({
    id: EDITED,
    typeId: 'com.example.notes/note@2',
    createdAt: new Date('2026-01-04T09:00:00.000Z'),
    updatedAt: new Date('2026-01-04T11:00:00.000Z'),
    content: { title: 'Marmalade', text: 'Simmer the marmalade' },
    version: 3,
    parentId: NOTE_AT_1,
    appId: 'com.example.notes',
    createdBy: { subjectId: 'did:key:alice', principalId: 'did:key:notes-app' },
    associations: [{ kind: 'tag', label: 'recipe' }],
  });
});

test('a stored version history reads back, newest first', async () => {
  const stack = await openCopy();

  expect(await stack.getVersions(EDITED)).toEqual([
    {
      version: 2,
      typeId: 'com.example.notes/note@2',
      content: { title: 'Jam', text: 'Simmer the marmalade', stars: 4 },
      updatedAt: new Date('2026-01-04T10:00:00.000Z'),
      createdBy: { subjectId: 'did:key:alice', principalId: 'did:key:notes-app' },
      updatedBy: { subjectId: 'did:key:bob' },
    },
    {
      version: 1,
      typeId: 'com.example.notes/note@2',
      content: { title: 'Jam', text: 'Buy oranges', stars: 1 },
      updatedAt: new Date('2026-01-04T09:00:00.000Z'),
      createdBy: { subjectId: 'did:key:alice', principalId: 'did:key:notes-app' },
      updatedBy: { subjectId: 'did:key:alice', principalId: 'did:key:notes-app' },
    },
  ]);
});

test('a stored journal reads back, oldest first', async () => {
  const stack = await openCopy();
  const typeId = 'com.example.notes/note@2';

  expect(await stack.getJournal(EDITED)).toEqual([
    {
      seq: 1,
      at: new Date('2026-01-04T09:00:00.000Z'),
      kind: 'created',
      ops: ['create'],
      version: 1,
      typeId,
      actor: {
        subjectId: 'did:key:alice',
        principalId: 'did:key:notes-app',
        appId: 'com.example.notes',
      },
    },
    {
      seq: 2,
      at: new Date('2026-01-04T10:00:00.000Z'),
      kind: 'changed',
      ops: ['patch'],
      version: 2,
      typeId,
      actor: { subjectId: 'did:key:bob' },
    },
    {
      seq: 3,
      at: new Date('2026-01-04T11:00:00.000Z'),
      kind: 'changed',
      ops: ['patch'],
      version: 3,
      typeId,
    },
    {
      seq: 4,
      at: new Date('2026-01-04T12:00:00.000Z'),
      kind: 'changed',
      ops: ['associate'],
      version: 3,
      typeId,
      associations: [{ op: 'add', association: { kind: 'tag', label: 'recipe' } }],
    },
    {
      seq: 5,
      at: new Date('2026-01-04T13:00:00.000Z'),
      kind: 'changed',
      ops: ['reparent'],
      version: 3,
      typeId,
      parentId: NOTE_AT_1,
      previousParentId: null,
    },
  ]);
});

test('a record stored at an older type version reads back at that version', async () => {
  const stack = await openCopy();

  expect(await stack.get(NOTE_AT_1)).toEqual({
    id: NOTE_AT_1,
    typeId: 'com.example.notes/note@1',
    createdAt: new Date('2026-01-02T09:00:00.000Z'),
    updatedAt: new Date('2026-01-02T09:00:00.000Z'),
    content: { title: 'Bread', body: 'Feed the sourdough starter' },
    version: 1,
  });
  expect((await stack.getType('com.example.notes/note@1'))?.schema).toEqual({
    title: { kind: 'string', required: true },
    body: { kind: 'text' },
  });
  expect(await stack.getType('com.example.notes/note@2')).toMatchObject({
    migratesFrom: 'com.example.notes/note@1',
    schema: {
      title: { kind: 'string', required: true },
      text: { kind: 'text' },
      stars: { kind: 'number' },
    },
  });
});

test('stored soft-deleted and unlisted records stay out of queries and read back by id', async () => {
  const stack = await openCopy();

  const { records } = await stack.query({ filter: { baseId: 'com.example.notes/note' } });
  expect(new Set(records.map(({ id }) => id))).toEqual(new Set([NOTE_AT_1, EDITED, SHARED]));

  expect(await stack.get(DELETED)).toBeNull();
  expect(await stack.get(DELETED, { includeDeleted: true })).toEqual({
    id: DELETED,
    typeId: 'com.example.notes/note@2',
    createdAt: new Date('2026-01-06T09:00:00.000Z'),
    updatedAt: new Date('2026-01-06T10:00:00.000Z'),
    deletedAt: new Date('2026-01-06T10:00:00.000Z'),
    content: { title: 'Deleted' },
    version: 2,
  });
  expect(await stack.get(UNLISTED)).toEqual({
    id: UNLISTED,
    typeId: 'com.example.notes/note@2',
    createdAt: new Date('2026-01-07T09:00:00.000Z'),
    updatedAt: new Date('2026-01-07T09:00:00.000Z'),
    unlistedAt: new Date('2026-01-07T09:00:00.000Z'),
    content: { title: 'Unlisted' },
    version: 1,
  });
});

// Associations and permissions are sets, so they are compared as sets.
test('stored associations and permissions read back', async () => {
  const stack = await openCopy();
  const shared = await stack.get(SHARED);

  expect(new Set(shared?.associations)).toEqual(
    new Set([
      { kind: 'tag', label: 'kitchen' },
      { kind: 'relationship', label: 'about', target: { kind: 'record', recordId: EDITED } },
    ]),
  );
  expect(new Set(shared?.permissions)).toEqual(
    new Set([
      { kind: 'anyone', label: 'read' },
      {
        kind: 'permission',
        label: 'write',
        grantee: { kind: 'entity', entityId: 'did:key:alice' },
      },
      {
        kind: 'permission',
        label: 'read',
        grantee: { kind: 'group', groupId: GROUP, role: 'member' },
      },
    ]),
  );
});

test('a stored _entity, _group roster and _grant read back', async () => {
  const stack = await openCopy();

  expect(await stack.getEntityByDid('did:key:alice')).toMatchObject({
    id: ENTITY,
    typeId: '_entity@1',
    content: { did: 'did:key:alice', name: 'Alice Example', handle: 'alice' },
  });

  const group = await stack.get(GROUP);
  expect(group).toMatchObject({
    typeId: '_group@1',
    content: { name: 'Book Club', handle: 'book-club' },
  });
  // The owner is there because a group's author is its first admin.
  expect(new Set(group?.associations)).toEqual(
    new Set([
      {
        kind: 'relationship',
        label: 'admin',
        target: { kind: 'entity', entityId: 'did:key:owner' },
      },
      {
        kind: 'relationship',
        label: 'admin',
        target: { kind: 'entity', entityId: 'did:key:alice' },
      },
      {
        kind: 'relationship',
        label: 'member',
        target: { kind: 'entity', entityId: 'did:key:bob' },
      },
    ]),
  );

  expect(await stack.get(GRANT)).toMatchObject({
    typeId: '_grant@1',
    content: {
      baseId: 'com.example.notes/note',
      actions: ['create', 'read-own'],
      grantee: { kind: 'group', groupId: GROUP, role: 'member' },
    },
  });
});

test('full-text search finds a stored record', async () => {
  const stack = await openCopy();

  const { records } = await stack.query({ filter: { search: 'sourdough' } });
  expect(records.map(({ id }) => id)).toEqual([NOTE_AT_1]);
});

test('a stored stack takes a create and a patch, and holds both when reopened', async () => {
  const before = await openCopy();
  const created = await before.create('com.example.notes/note@2', { title: 'Chutney' });
  await before.patchContent(EDITED, { text: 'Bottle the preserves' });
  await closeCopy();

  const stack = await openCopy();
  expect(await stack.get(created.id)).toMatchObject({
    typeId: 'com.example.notes/note@2',
    content: { title: 'Chutney' },
    version: 1,
  });
  expect(await stack.get(EDITED)).toMatchObject({
    content: { title: 'Marmalade', text: 'Bottle the preserves' },
    version: 4,
  });
  expect(await stack.getVersion(EDITED, 3)).toMatchObject({
    content: { title: 'Marmalade', text: 'Simmer the marmalade' },
  });
  expect(
    (await stack.getJournal(EDITED, { afterSeq: 5 })).map(({ seq, ops }) => [seq, ops]),
  ).toEqual([[6, ['patch']]]);

  const search = async (text: string) =>
    (await stack.query({ filter: { search: text } })).records.map(({ id }) => id);
  expect(await search('chutney')).toEqual([created.id]);
  expect(await search('preserves')).toEqual([EDITED]);
  expect(await search('simmer')).toEqual([]);
});
