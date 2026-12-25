import type { WireError, WireRosterResponse } from '@haverstack/wire-types';
import type { ConformanceFixture } from './types.js';

// GET /roster serves the _group record _config.rosterId names, so a client
// that cannot read _config can still find it (docs/spec/wire-format.md
// § Roster). Gated and presented as GET /records/:id?includeDeleted=true.

const NO_ROSTER: WireError = {
  error: { code: 'not_found', message: 'No roster found.' },
};

export const getRosterFixtures: ConformanceFixture<undefined, WireRosterResponse | WireError>[] = [
  {
    name: 'get-roster-found',
    description:
      'GET /roster answers the _group record that _config.rosterId names, as GET /records/:id ' +
      'would serve it. Assumes the requester is did:key:member, who reads the group through ' +
      "the group's own read permission.",
    method: 'GET',
    path: '/roster',
    responseStatus: 200,
    responseBody: {
      id: '1hk153x00001',
      typeId: '_group@1',
      createdAt: '2024-01-01T00:00:00.000Z',
      updatedAt: '2024-01-01T00:00:00.000Z',
      content: { name: 'Members' },
      version: 1,
      associations: [
        {
          kind: 'relationship',
          label: 'admin',
          target: { kind: 'entity', entityId: 'did:key:admin' },
        },
        {
          kind: 'relationship',
          label: 'member',
          target: { kind: 'entity', entityId: 'did:key:member' },
        },
      ],
      permissions: [
        {
          kind: 'permission',
          label: 'read',
          grantee: { kind: 'group', groupId: '1hk153x00001', role: 'member' },
        },
      ],
    },
  },
  {
    name: 'get-roster-soft-deleted',
    description:
      'A designated roster that is soft-deleted is served as its tombstone to a requester who ' +
      'may read it, as GET /records/:id?includeDeleted=true serves one. Only a direct write to ' +
      'the store reaches this state: a stack refuses to delete the roster _config names. ' +
      'Assumes the requester is not the owner, and reads the record through its "anyone" ' +
      'permission. See docs/spec/versioning.md § The tombstone is literal.',
    method: 'GET',
    path: '/roster',
    responseStatus: 200,
    responseBody: {
      id: '1hk153x00001',
      typeId: '_group@1',
      createdAt: '2024-01-01T00:00:00.000Z',
      updatedAt: '2024-01-02T00:00:00.000Z',
      content: {},
      version: 2,
      deletedAt: '2024-01-02T00:00:00.000Z',
      permissions: [{ kind: 'anyone', label: 'read' }],
    },
  },
  {
    name: 'get-roster-none-designated',
    description:
      'GET /roster on a stack whose _config names no roster answers 404 / code "not_found", ' +
      'which APIAdapter reads as null.',
    method: 'GET',
    path: '/roster',
    responseStatus: 404,
    responseBody: NO_ROSTER,
  },
  {
    name: 'get-roster-unreadable',
    description:
      'A designated roster the requester cannot read answers exactly as a stack with none ' +
      'does — same status, code and message — so the 404 never says a roster exists, nor names ' +
      'its id. See docs/spec/disclosure.md § Which refusal a Record answers with.',
    method: 'GET',
    path: '/roster',
    responseStatus: 404,
    responseBody: NO_ROSTER,
  },
];
