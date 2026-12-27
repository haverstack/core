/**
 * APIAdapter.succeed(): what it sends, and how it tells a refused chain
 * from a refused session. See docs/spec/wire-format.md § Succession.
 */
import { describe, expect, test } from 'vitest';
import { DelegationRefusedError, StackConflictError } from '@haverstack/core';
import { generateDidKeypair } from '@haverstack/core/did';
import { didCredentialFromKeypair } from '@haverstack/core/wire';
import {
  APIAdapter,
  APIAdapterAuthError,
  APIAdapterError,
  APIAdapterReauthError,
} from '../src/index.js';
import {
  BASE_URL,
  DISCOVERY,
  TOKEN,
  emptyOk,
  jsonResponse,
  mockFetch,
  openAdapter,
  useFetchMock,
} from './helpers.js';

useFetchMock();

const FROM = 'did:key:z6MkOld';
const TO = 'did:key:z6MkNew';
const CHAIN = [Uint8Array.of(0xfb, 0xff), Uint8Array.of(1)];

const unauthorized = () => new Response(null, { status: 401 });
const chainRefused = () =>
  jsonResponse({ error: { code: 'invalid_delegation', message: 'Expired.' } }, 401);

const mockHandshake = (did: string, token: string): void => {
  mockFetch.mockResolvedValueOnce(
    jsonResponse({ nonce: 'k7Qm2Zx', expiresAt: '2030-01-01T00:00:00.000Z' }),
  );
  mockFetch.mockResolvedValueOnce(jsonResponse({ token, principalId: did, subjectId: did }));
};

/** An adapter that can renew its session, with the handshake's calls cleared. */
const openWithCredential = async () => {
  const credential = didCredentialFromKeypair(await generateDidKeypair());
  mockFetch.mockResolvedValueOnce(
    jsonResponse({ ...DISCOVERY, auth: { methods: ['did-challenge'] } }),
  );
  mockHandshake(credential.did, 'first');
  const adapter = await APIAdapter.open({ url: BASE_URL, credential });
  mockFetch.mockClear();
  return { adapter, did: credential.did };
};

const tokensSent = () =>
  mockFetch.mock.calls
    .filter(([url]) => url === `${BASE_URL}/identity/succeed`)
    .map(([, init]) => (init.headers as Record<string, string>).Authorization);

describe('APIAdapter.succeed()', () => {
  test('posts the chain as base64url under the bearer token and returns from and to', async () => {
    const adapter = await openAdapter();
    mockFetch.mockResolvedValueOnce(jsonResponse({ from: FROM, to: TO, later: 'addition' }));
    expect(await adapter.succeed(CHAIN)).toEqual({ from: FROM, to: TO });

    const [url, init] = mockFetch.mock.lastCall as [string, RequestInit];
    expect(url).toBe(`${BASE_URL}/identity/succeed`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ delegationChain: ['-_8', 'AQ'] });
    expect(tokensSent()).toEqual([`Bearer ${TOKEN}`]);
  });

  test('the owner’s own succession moves ownerEntityId, and anyone else’s does not', async () => {
    const adapter = await openAdapter();
    const owner = adapter.ownerEntityId;
    mockFetch.mockResolvedValueOnce(jsonResponse({ from: FROM, to: TO }));
    await adapter.succeed(CHAIN);
    expect(adapter.ownerEntityId).toBe(owner);
    mockFetch.mockResolvedValueOnce(jsonResponse({ from: owner, to: TO }));
    await adapter.succeed(CHAIN);
    expect(adapter.ownerEntityId).toBe(TO);
  });

  test('a 409 is a StackConflictError, with or without a body', async () => {
    const adapter = await openAdapter();
    mockFetch.mockResolvedValueOnce(
      jsonResponse({ error: { code: 'conflict', message: 'Already succeeded.' } }, 409),
    );
    await expect(adapter.succeed(CHAIN)).rejects.toThrow(
      new StackConflictError('Already succeeded.'),
    );
    mockFetch.mockResolvedValueOnce(new Response(null, { status: 409 }));
    await expect(adapter.succeed(CHAIN)).rejects.toThrow(StackConflictError);
  });

  test('a refused chain is a DelegationRefusedError, and renews nothing', async () => {
    const { adapter } = await openWithCredential();
    mockFetch.mockResolvedValueOnce(chainRefused());
    await expect(adapter.succeed(CHAIN)).rejects.toThrow(new DelegationRefusedError('Expired.'));
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  test('a refused session is renewed, and the chain sent again', async () => {
    const { adapter, did } = await openWithCredential();
    mockFetch.mockResolvedValueOnce(unauthorized());
    mockHandshake(did, 'second');
    mockFetch.mockResolvedValueOnce(jsonResponse({ from: FROM, to: did }));
    expect(await adapter.succeed(CHAIN)).toEqual({ from: FROM, to: did });
    expect(tokensSent()).toEqual(['Bearer first', 'Bearer second']);
  });

  test('a chain refused after a renewal is still a DelegationRefusedError', async () => {
    const { adapter, did } = await openWithCredential();
    mockFetch.mockResolvedValueOnce(unauthorized());
    mockHandshake(did, 'second');
    mockFetch.mockResolvedValueOnce(chainRefused());
    await expect(adapter.succeed(CHAIN)).rejects.toThrow(DelegationRefusedError);
  });

  test('a 401 naming no refused chain is an auth error', async () => {
    const bare = await openAdapter();
    mockFetch.mockResolvedValueOnce(unauthorized());
    await expect(bare.succeed(CHAIN)).rejects.toThrow(APIAdapterAuthError);

    const { adapter, did } = await openWithCredential();
    mockFetch.mockResolvedValueOnce(unauthorized());
    mockHandshake(did, 'second');
    mockFetch.mockResolvedValueOnce(unauthorized());
    await expect(adapter.succeed(CHAIN)).rejects.toThrow(APIAdapterReauthError);
  });

  test('a 200 with no body is an APIAdapterError naming the endpoint', async () => {
    const adapter = await openAdapter();
    mockFetch.mockResolvedValueOnce(emptyOk());
    const attempt = adapter.succeed(CHAIN);
    await expect(attempt).rejects.toThrow(APIAdapterError);
    await expect(attempt).rejects.toThrow('POST /identity/succeed');
  });
});
