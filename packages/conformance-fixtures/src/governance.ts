import type {
  WireError,
  WireGovernanceLogEntry,
  WireGovernanceLogResponse,
} from '@haverstack/wire-types';
import type { ConformanceFixture } from './types.js';

// GET /governance serves the changes made to who governs the stack, to the
// people on its roster (docs/spec/wire-format.md § Governance log). Every
// 200 here answers from the one history below, on a stack whose roster is
// 1hk153x00001.

const ROSTER_CREATED: WireGovernanceLogEntry = {
  recordId: '1hk153x00001',
  entry: {
    seq: 1,
    at: '2024-01-01T00:00:00.000Z',
    kind: 'created',
    ops: ['create'],
    version: 1,
    typeId: '_group@1',
    actor: { subjectId: 'entity-owner-123' },
  },
};
const ROSTER_DESIGNATED: WireGovernanceLogEntry = {
  recordId: '_config',
  entry: {
    seq: 1,
    at: '2024-01-02T00:00:00.000Z',
    kind: 'changed',
    ops: ['patch'],
    version: 2,
    typeId: '_config@1',
    actor: { subjectId: 'entity-owner-123' },
  },
};
const MEMBER_ADDED: WireGovernanceLogEntry = {
  recordId: '1hk153x00001',
  entry: {
    seq: 2,
    at: '2024-01-03T00:00:00.000Z',
    kind: 'changed',
    ops: ['associate'],
    version: 1,
    typeId: '_group@1',
    actor: { subjectId: 'did:key:admin' },
    associations: [
      {
        op: 'add',
        association: {
          kind: 'relationship',
          label: 'member',
          target: { kind: 'entity', entityId: 'did:key:member' },
        },
      },
    ],
  },
};
const ROSTER_SHARED: WireGovernanceLogEntry = {
  recordId: '1hk153x00001',
  entry: {
    seq: 3,
    at: '2024-01-04T00:00:00.000Z',
    kind: 'changed',
    ops: ['reshare'],
    version: 1,
    typeId: '_group@1',
    actor: { subjectId: 'entity-owner-123' },
    associations: [
      {
        op: 'add',
        association: {
          kind: 'permission',
          label: 'read',
          grantee: { kind: 'group', groupId: '1hk153x00001', role: 'member' },
        },
      },
    ],
  },
};

/** What core mints for ROSTER_DESIGNATED. Opaque: a server's own may differ. */
const CURSOR = 'WzE3MDQxNTM2MDAwMDAsIl9jb25maWciLDFd';

const NO_LOG: WireError = {
  error: {
    code: 'not_found',
    message: 'This stack has no governance log: `_config` designates no roster.',
  },
};

export const getGovernanceLogFixtures: ConformanceFixture<
  undefined,
  WireGovernanceLogResponse | WireError
>[] = [
  {
    name: 'get-governance-log-page-reports-a-cursor-to-resume-from',
    description:
      'The first page of a longer log, oldest first across every Record it covers. cursor is ' +
      'the only end-of-log signal, since a server may answer a page shorter than the limit ' +
      'asked for. Its value is opaque and is sent back as after; a server that mints its own ' +
      'substitutes that here and in the next fixture. Assumes the requester is did:key:admin, ' +
      'on the roster since its creation. See docs/spec/wire-format.md § Governance log.',
    method: 'GET',
    path: '/governance?limit=2',
    responseStatus: 200,
    responseBody: { entries: [ROSTER_CREATED, ROSTER_DESIGNATED], cursor: CURSOR },
  },
  {
    name: 'get-governance-log-last-page-ends-with-a-null-cursor',
    description:
      'The page above resumed: the entries after the last one it held, none repeated and none ' +
      'skipped, and cursor null because nothing follows.',
    method: 'GET',
    path: `/governance?after=${CURSOR}&limit=2`,
    responseStatus: 200,
    responseBody: { entries: [MEMBER_ADDED, ROSTER_SHARED], cursor: null },
  },
  {
    name: 'get-governance-log-member-sees-their-own-time-whole',
    description:
      'The same log read by did:key:member, who joined part way through it: it starts at the ' +
      'entry that added them. The permission element of the reshare is served, though the ' +
      'journal endpoint would refuse this requester: who was given access is the governance ' +
      'change. See docs/spec/journal.md § Who sees which entries.',
    method: 'GET',
    path: '/governance',
    responseStatus: 200,
    responseBody: { entries: [MEMBER_ADDED, ROSTER_SHARED], cursor: null },
  },
  {
    name: 'get-governance-log-permission-denied-never-a-member',
    description:
      'A requester who can read the roster and was never on it gets 403 / code "permission". ' +
      "Assumes the requester reads 1hk153x00001 through the group's own permissions.",
    method: 'GET',
    path: '/governance',
    responseStatus: 403,
    responseBody: {
      error: {
        code: 'permission',
        message: "Only a member of the stack's roster can read its governance log",
      },
    },
  },
  {
    name: 'get-governance-log-permission-denied-delegated-app',
    description:
      'An app acting for a member, or for the owner, gets 403 / code "permission", whether or ' +
      'not a roster is designated: roster membership never counts for a delegated principal. ' +
      'See docs/spec/journal.md § Who sees which entries.',
    method: 'GET',
    path: '/governance',
    responseStatus: 403,
    responseBody: {
      error: {
        code: 'permission',
        message:
          'The governance log is read by a member acting as itself, never by an app acting for one',
      },
    },
  },
  {
    name: 'get-governance-log-none-designated',
    description:
      'A stack whose _config names no roster answers 404 / code "not_found", never an empty ' +
      'log, which would say that nothing had changed.',
    method: 'GET',
    path: '/governance',
    responseStatus: 404,
    responseBody: NO_LOG,
  },
  {
    name: 'get-governance-log-unreadable-roster',
    description:
      'A requester who was never on the roster and cannot read it is answered exactly as a ' +
      'stack with none answers: same status, code and message, so the 404 never says a roster ' +
      'exists. See docs/spec/disclosure.md § Which refusal a Record answers with.',
    method: 'GET',
    path: '/governance',
    responseStatus: 404,
    responseBody: NO_LOG,
  },
  {
    name: 'get-governance-log-malformed-cursor',
    description:
      'An after the server cannot decode is 400 / code "bad_request", rather than read as the ' +
      'start of the log.',
    method: 'GET',
    path: '/governance?after=not-a-valid-cursor',
    responseStatus: 400,
    responseBody: {
      error: {
        code: 'bad_request',
        message: 'Invalid governance log cursor: malformed "not-a-valid-cursor"',
      },
    },
  },
  {
    name: 'get-governance-log-limit-zero',
    description:
      'A limit that is not a positive integer is 400 / code "bad_request", never an empty page: ' +
      'its null cursor would say the log had ended.',
    method: 'GET',
    path: '/governance?limit=0',
    responseStatus: 400,
    responseBody: {
      error: {
        code: 'bad_request',
        message: 'Invalid governance log limit 0: expected a positive integer.',
      },
    },
  },
];
