import type { WireRecord } from '@haverstack/wire-types';
import type { ConformanceFixture } from './types.js';

export const commitMigrationFixtures: ConformanceFixture<
  { toTypeId: string; content: Record<string, unknown> },
  WireRecord
>[] = [
  {
    name: 'commit-migration',
    description:
      'POST /records/:id/migrate is the only way typeId changes after creation. Body carries ' +
      "the full post-migration content (computed client-side by the type's owning app); the " +
      "server validates it against toTypeId's schema before writing.",
    method: 'POST',
    path: '/records/1hk153x00001/migrate',
    requestBody: { toTypeId: 'com.example/note@2', content: { title: 'Hello', pinned: false } },
    responseStatus: 200,
    responseBody: {
      id: '1hk153x00001',
      typeId: 'com.example/note@2',
      createdAt: '2024-01-01T00:00:00.000Z',
      updatedAt: '2024-01-05T00:00:00.000Z',
      content: { title: 'Hello', pinned: false },
      version: 5,
    },
  },
  {
    name: 'commit-migration-installed-app-into-commons',
    description:
      "POST /records/:id/migrate from an installed app moving a record out of the app's own " +
      'family into a commons type is admitted when the owner approved that move. Assumes the ' +
      "session is an undelegated key linked to a live install whose defines include the record's " +
      'type, com.example.notes/note@1, and whose migratesInto lists ' +
      '{ from: "com.example.notes/note", to: "org.haverstack/note@1" }, and that the key itself ' +
      'is granted update-any (with read-any) on com.example.notes/note and create on ' +
      'org.haverstack/note. The target takes no update grant. See docs/spec/apps.md ' +
      "§ Migrating into a family the app doesn't own.",
    method: 'POST',
    path: '/records/1hk153x00001/migrate',
    requestBody: { toTypeId: 'org.haverstack/note@1', content: { text: 'Hello' } },
    responseStatus: 200,
    responseBody: {
      id: '1hk153x00001',
      typeId: 'org.haverstack/note@1',
      createdAt: '2024-01-01T00:00:00.000Z',
      updatedAt: '2024-01-05T00:00:00.000Z',
      content: { text: 'Hello' },
      version: 2,
    },
  },
];
