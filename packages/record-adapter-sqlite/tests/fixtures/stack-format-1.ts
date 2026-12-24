/**
 * Wrote stack-format-1.db, the saved stack that stored-stack.test.ts opens.
 *
 * The fixture is never regenerated to make a failing test pass. It stands
 * for every stack file already on someone's disk: a failure means that
 * existing stacks would break, and the change that caused it is what has to
 * move. This script is kept to show what the file holds and how it was made.
 * A new format version gets a fixture and a script of its own.
 *
 * It refuses to overwrite a file. After `pnpm run build`, from this package:
 *
 *   node tests/fixtures/stack-format-1.ts <new file>
 *
 * Node 22 before 22.18 also needs --experimental-strip-types. The clock is
 * mocked and every id is given, so the test can name each value it expects.
 */
import { mock } from 'node:test';
import { Stack } from '@haverstack/core';
import { combineAdapters } from '@haverstack/core/adapter';
import type { StackBlobAdapter } from '@haverstack/core/adapter';
import { NativeSQLiteRecordAdapter } from '../../dist/index.js';

const path = process.argv[2];
if (!path) throw new Error('Usage: node tests/fixtures/stack-format-1.ts <new file>');

const OWNER = 'did:key:owner';
const ALICE = 'did:key:alice';
const BOB = 'did:key:bob';
const APP = 'did:key:notes-app';

const at = (time: string) => mock.timers.setTime(Date.parse(time));
mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-01-01T09:00:00.000Z') });

const record = await NativeSQLiteRecordAdapter.open({
  path,
  create: 'exclusive',
  ownerEntityId: OWNER,
});
// The fixture holds no attachments, so nothing reaches the blob half.
const stack = await Stack.open(combineAdapters({ record, blob: {} as StackBlobAdapter }));

await stack.defineType({
  id: 'com.example.notes/note@1',
  name: 'Note',
  schema: { title: { kind: 'string', required: true }, body: { kind: 'text' } },
});

at('2026-01-02T09:00:00.000Z');
await stack.create(
  'com.example.notes/note@1',
  { title: 'Bread', body: 'Feed the sourdough starter' },
  { id: '1kdyyysm0001' },
);

// Not additive, so it takes a new version: `body` becomes `text`.
await stack.defineType({
  id: 'com.example.notes/note@2',
  name: 'Note',
  schema: {
    title: { kind: 'string', required: true },
    text: { kind: 'text' },
    stars: { kind: 'number' },
  },
  migratesFrom: 'com.example.notes/note@1',
});

at('2026-01-03T09:00:00.000Z');
await stack.create(
  '_entity@1',
  { did: ALICE, name: 'Alice Example', handle: 'alice' },
  { id: '1ke1hbgm0001' },
);
await stack.create(
  '_group@1',
  { name: 'Book Club', handle: 'book-club' },
  {
    id: '1ke1hbgm0002',
    associations: [
      { kind: 'relationship', label: 'admin', target: { kind: 'entity', entityId: ALICE } },
      { kind: 'relationship', label: 'member', target: { kind: 'entity', entityId: BOB } },
    ],
  },
);
await stack.create(
  '_grant@1',
  {
    baseId: 'com.example.notes/note',
    actions: ['create', 'read-own'],
    grantee: { kind: 'group', groupId: '1ke1hbgm0002', role: 'member' },
  },
  { id: '1ke1hbgm0003' },
);

at('2026-01-04T09:00:00.000Z');
await stack.create(
  'com.example.notes/note@2',
  { title: 'Jam', text: 'Buy oranges', stars: 1 },
  {
    id: '1ke43r7m0001',
    createdBy: { subjectId: ALICE, principalId: APP },
    appId: 'com.example.notes',
  },
);
at('2026-01-04T10:00:00.000Z');
await stack.patchContent(
  '1ke43r7m0001',
  { text: 'Simmer the marmalade', stars: 4 },
  { actor: { subjectId: BOB } },
);
at('2026-01-04T11:00:00.000Z');
await stack.patchContent('1ke43r7m0001', { title: 'Marmalade', stars: null });
at('2026-01-04T12:00:00.000Z');
await stack.editAssociations('1ke43r7m0001', [
  { op: 'add', association: { kind: 'tag', label: 'recipe' } },
]);
at('2026-01-04T13:00:00.000Z');
await stack.setParent('1ke43r7m0001', '1kdyyysm0001');

at('2026-01-05T09:00:00.000Z');
await stack.create(
  'com.example.notes/note@2',
  { title: 'Shared' },
  {
    id: '1ke6p4ym0001',
    associations: [
      { kind: 'tag', label: 'kitchen' },
      {
        kind: 'relationship',
        label: 'about',
        target: { kind: 'record', recordId: '1ke43r7m0001' },
      },
    ],
    permissions: [
      { kind: 'anyone', label: 'read' },
      { kind: 'permission', label: 'write', grantee: { kind: 'entity', entityId: ALICE } },
      {
        kind: 'permission',
        label: 'read',
        grantee: { kind: 'group', groupId: '1ke1hbgm0002', role: 'member' },
      },
    ],
  },
);

at('2026-01-06T09:00:00.000Z');
await stack.create('com.example.notes/note@2', { title: 'Deleted' }, { id: '1ke98hnm0001' });
at('2026-01-06T10:00:00.000Z');
await stack.delete('1ke98hnm0001');

at('2026-01-07T09:00:00.000Z');
await stack.create(
  'com.example.notes/note@2',
  { title: 'Unlisted' },
  { id: '1kebtycm0001', unlisted: true },
);

await stack.close();
