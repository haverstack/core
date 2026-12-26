/**
 * The governance log over the wire. The server here is a real Stack behind
 * core's own request parser and wire encoders, answering through
 * ScopedStack, so a remote answer can be compared with the local one.
 * See docs/spec/wire-format.md § Governance log.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  Stack,
  StackBadRequestError,
  StackError,
  StackNotFoundError,
  StackPermissionError,
} from '@haverstack/core';
import type { StackClient } from '@haverstack/core';
import { MemoryAdapter } from '@haverstack/core/testing';
import { parseGovernanceLogParams } from '@haverstack/core/wire';
import {
  WIRE_ERROR_STATUS,
  serializeError,
  serializeGovernanceLogEntry,
  serializeType,
} from '@haverstack/wire-types';
import { APIAdapter, APIAdapterError } from '../src/index.js';
import {
  BASE_URL,
  DISCOVERY,
  OWNER,
  jsonResponse,
  mockFetch,
  openAdapter,
  useFetchMock,
} from './helpers.js';

useFetchMock();

const ADMIN = 'did:key:admin';
const MEMBER = 'did:key:member';
const STRANGER = 'did:key:stranger';

let store: MemoryAdapter;
let host: Stack;

const tick = () => vi.advanceTimersByTime(1000);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-01T00:00:00Z') });
  store = await MemoryAdapter.open({ ownerEntityId: OWNER });
  host = await Stack.open(store);
});
afterEach(() => {
  vi.useRealTimers();
});

const on = (label: 'admin' | 'member', entityId: string) =>
  ({ kind: 'relationship', label, target: { kind: 'entity', entityId } }) as const;

/** A roster MEMBER joins part way through a log of eight entries. */
async function governed(): Promise<string> {
  const { id } = await host.create(
    '_group@1',
    { name: 'Members' },
    { associations: [on('admin', ADMIN)] },
  );
  tick();
  await host.patchContent('_config', { rosterId: id });
  tick();
  await host.editAssociations(id, [{ op: 'add', association: on('member', MEMBER) }]);
  tick();
  await host.grantType('com.example/note', {
    actions: ['read-any'],
    grantee: { kind: 'group', groupId: id, role: 'member' },
  });
  for (const name of ['Club', 'Society', 'Guild', 'Union']) {
    tick();
    await host.patchContent(id, { name });
  }
  return id;
}

/** Answer as `client`, never serving more than `cap` entries at once. */
function serve(client: StackClient, cap: number) {
  mockFetch.mockImplementation(async (input: string) => {
    const url = new URL(input);
    const path = decodeURIComponent(url.pathname);
    if (path === '/.well-known/stack') return jsonResponse(DISCOVERY);
    if (path.startsWith('/types/')) {
      const type = await store.getType(path.slice('/types/'.length));
      return type ? jsonResponse(serializeType(type)) : jsonResponse(undefined, 404);
    }
    if (path !== '/governance') return jsonResponse(undefined, 404);
    try {
      const query = parseGovernanceLogParams(url);
      const page = await client.getGovernanceLog({
        ...query,
        limit: Math.min(query.limit ?? cap, cap),
      });
      return jsonResponse({
        entries: page.entries.map(serializeGovernanceLogEntry),
        cursor: page.cursor,
      });
    } catch (err) {
      if (!(err instanceof StackError)) throw err;
      return jsonResponse(serializeError(err), WIRE_ERROR_STATUS[err.code]);
    }
  });
}

const remote = async () => Stack.open(await APIAdapter.open({ url: BASE_URL, token: 'token' }));
const requests = () =>
  mockFetch.mock.calls.map(([u]) => String(u)).filter((u) => u.includes('/governance'));

describe('a Stack over APIAdapter answers as the host does', () => {
  test.each([
    ['the owner', OWNER],
    ['an admin', ADMIN],
    ['a member', MEMBER],
  ])('%s gets the whole log from a server returning short pages', async (_name, entity) => {
    await governed();
    const view = host.asEntity(entity);
    const local = await view.getGovernanceLog();
    serve(view, 2);

    expect(await (await remote()).getGovernanceLog()).toEqual(local);
    expect(requests()).toHaveLength(Math.ceil(local.entries.length / 2));
  });

  test('a bounded read stops at its limit, with a cursor the next read resumes from', async () => {
    await governed();
    const view = host.asEntity(ADMIN);
    serve(view, 2);
    const stack = await remote();

    const first = await stack.getGovernanceLog({ limit: 3 });
    expect(first).toEqual(await view.getGovernanceLog({ limit: 3 }));
    expect(first.entries).toHaveLength(3);
    const rest = await stack.getGovernanceLog({ after: first.cursor! });
    expect(rest.cursor).toBeNull();
    expect([...first.entries, ...rest.entries]).toEqual((await view.getGovernanceLog()).entries);
  });

  test('each refusal arrives as the class the host threw', async () => {
    serve(host.asEntity(OWNER), 2);
    const stack = await remote();
    await expect(stack.getGovernanceLog()).rejects.toThrow(StackNotFoundError);

    const id = await governed();
    await expect(stack.getGovernanceLog({ after: 'nonsense' })).rejects.toThrow(
      StackBadRequestError,
    );
    serve(host.asEntity(STRANGER), 2);
    await expect(stack.getGovernanceLog()).rejects.toThrow(StackNotFoundError);
    await host.setAccess(id, [{ kind: 'anyone', label: 'read' }]);
    await expect(stack.getGovernanceLog()).rejects.toThrow(StackPermissionError);
  });

  test('a bad limit is refused without a request', async () => {
    serve(host, 2);
    const stack = await remote();
    await expect(stack.getGovernanceLog({ limit: 0 })).rejects.toThrow(StackBadRequestError);
    expect(requests()).toEqual([]);
  });
});

describe('APIAdapter.getGovernanceLog()', () => {
  const logged = (seq: number) => ({
    recordId: 'rec-roster',
    entry: {
      seq,
      at: '2024-01-01T00:00:00.000Z',
      kind: 'changed',
      ops: ['patch'],
      version: seq,
      typeId: '_group@1',
    },
  });

  test('sends back a cursor of any shape, encoded, and passes a foreign one through', async () => {
    const adapter = await openAdapter();
    mockFetch.mockResolvedValueOnce(jsonResponse({ entries: [logged(1)], cursor: 'a+/=&b' }));
    mockFetch.mockResolvedValueOnce(jsonResponse({ entries: [logged(2)], cursor: null }));
    const { entries } = await adapter.getGovernanceLog({ after: 'page:1' });
    expect(entries.map((e) => e.entry.seq)).toEqual([1, 2]);
    expect(requests().map((u) => new URL(u).searchParams.get('after'))).toEqual([
      'page:1',
      'a+/=&b',
    ]);
  });

  test('reports a cursor that does not move, rather than pass a prefix off as the log', async () => {
    const adapter = await openAdapter();
    mockFetch.mockImplementation(async () => jsonResponse({ entries: [logged(1)], cursor: 'x' }));
    await expect(adapter.getGovernanceLog()).rejects.toThrow(APIAdapterError);
    expect(requests()).toHaveLength(2);
  });

  test('keeps every entry of a page past the limit, since its cursor is past them too', async () => {
    const adapter = await openAdapter();
    mockFetch.mockResolvedValueOnce(
      jsonResponse({ entries: [logged(1), logged(2)], cursor: 'after-2' }),
    );
    const { entries, cursor } = await adapter.getGovernanceLog({ limit: 1 });
    expect(entries).toHaveLength(2);
    expect(cursor).toBe('after-2');
  });
});
