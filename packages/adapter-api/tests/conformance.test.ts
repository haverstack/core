/**
 * Drives APIAdapter through the shared wire-protocol fixtures from
 * @haverstack/conformance-fixtures, asserting it produces the documented
 * request for each fixture and parses the documented response. The same
 * fixtures are importable by a server implementation to assert the mirror
 * image: that its HTTP handlers accept the documented request and produce
 * the documented response. See that package for the fixture data itself.
 */
import { describe, test, expect } from 'vitest';
import {
  APIAdapter,
  APIAdapterAuthError,
  APIAdapterAuthUnsupportedError,
  APIAdapterError,
  APIAdapterHandshakeError,
} from '../src/index.js';
import {
  BASE_URL,
  DISCOVERY,
  jsonResponse,
  mockFetch,
  openAdapter as openDiscovered,
  useFetchMock,
} from './helpers.js';
import {
  createRecordFixtures,
  queryRecordsFixtures,
  patchContentFixtures,
  deleteRecordFixtures,
  undeleteRecordFixtures,
  editAssociationsFixtures,
  setAssociationsFixtures,
  editAccessFixtures,
  setAccessFixtures,
  setUnlistedFixtures,
  setParentFixtures,
  getVersionsFixtures,
  getVersionFixtures,
  getVersionsSequenceFixtures,
  restoreVersionFixtures,
  getJournalFixtures,
  listBlobsFixtures,
  getHeadFixtures,
  getRosterFixtures,
  getGovernanceLogFixtures,
  succeedFixtures,
  commitMigrationFixtures,
  installRequestFixtures,
  discoveryFixtures,
  errorResponseFixtures,
  attachmentUploadFixtures,
  authChallengeFixtures,
  authTokenFixtures,
  authSequenceFixtures,
  getRecordSequenceFixtures,
  AUTH_FIXTURE_ORIGIN,
  AUTH_FIXTURE_DID,
  AUTH_FIXTURE_NONCE,
  AUTH_FIXTURE_PAYLOAD,
  AUTH_FIXTURE_SIGNATURE,
  AUTH_FIXTURE_FOREIGN_SIGNATURE,
  AUTH_FIXTURE_DELEGATION,
  AUTH_FIXTURE_SUBJECT_DID,
} from '@haverstack/conformance-fixtures';
import type { DeepReadonly, AssociationEdit, StackType } from '@haverstack/core';
import {
  serializeGovernanceLogEntry,
  serializeRecord,
  serializeType,
} from '@haverstack/wire-types';
import type { WireAuthError, WireVersionsResponse } from '@haverstack/wire-types';
import {
  DelegationRefusedError,
  Stack,
  StackPermissionError,
  StackNotFoundError,
  StackConflictError,
  StackValidationError,
  StackBadRequestError,
  StackVersionConflictError,
  StackSchemaDriftError,
  StackPayloadTooLargeError,
  StackTimeoutError,
} from '@haverstack/core';
import {
  buildAuthChallengePayload,
  verifyAuthChallenge,
  base64urlDecode,
  didCredentialFromKeypair,
  parseGovernanceLogParams,
  parseQueryParams,
} from '@haverstack/core/wire';
import { generateDidKeypair } from '@haverstack/core/did';
import { resolveQuery } from '@haverstack/core/adapter';
import { MemoryAdapter } from '@haverstack/core/testing';
import type { AdapterQuery, PlainQuery } from '@haverstack/core/adapter';

useFetchMock();

/**
 * Fixtures are asserted against an unauthenticated client: no fixture's
 * documented request or response depends on a token being held.
 */
const openAdapter = (): Promise<APIAdapter> => openDiscovered(DISCOVERY, { token: undefined });

/** Record id embedded in a fixture path like "/records/rec-1" or ".../rec-1/permissions". */
const idFromPath = (path: string): string => path.split('/')[2].split('?')[0];

describe('discovery fixtures', () => {
  for (const fixture of discoveryFixtures) {
    test(fixture.name, async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));
      const adapter = await APIAdapter.open({ url: BASE_URL });

      const [url] = mockFetch.mock.lastCall as [string, RequestInit];
      expect(url).toBe(`${BASE_URL}${fixture.path}`);
      expect(adapter.ownerEntityId).toBe(fixture.responseBody!.ownerEntityId);
      expect(adapter.capabilities).toEqual(fixture.responseBody!.capabilities);
    });
  }
});

// The handshake fixtures carry a real DID, nonce and signature, so they
// pin the payload construction itself rather than only the JSON envelope
// around it — a server can verify one instead of trusting its own
// derivation. These assert the fixture data and core's implementation
// agree, in both directions.
describe('auth handshake fixtures', () => {
  const fixtureChallenge = {
    origin: AUTH_FIXTURE_ORIGIN,
    did: AUTH_FIXTURE_DID,
    nonce: AUTH_FIXTURE_NONCE,
  };

  const challengeFixture = authChallengeFixtures.find(
    (f) => f.name === 'auth-challenge-issues-nonce',
  )!;
  const tokenFixture = authTokenFixtures.find((f) => f.name === 'auth-token-issues-bearer-token')!;

  test('the payload core builds is the one the fixtures document', () => {
    expect(new TextDecoder().decode(buildAuthChallengePayload(fixtureChallenge))).toBe(
      AUTH_FIXTURE_PAYLOAD,
    );
  });

  test('the fixture signature verifies against that payload', async () => {
    expect(
      await verifyAuthChallenge(fixtureChallenge, base64urlDecode(AUTH_FIXTURE_SIGNATURE)),
    ).toBe(true);
  });

  test('the foreign-signature fixture is well-formed and verifies for nobody', async () => {
    // Decodes as a signature — the fixture pins a rejected credential, not
    // a malformed request, so it has to be a real signature by another key.
    expect(base64urlDecode(AUTH_FIXTURE_FOREIGN_SIGNATURE).length).toBe(64);
    expect(
      await verifyAuthChallenge(fixtureChallenge, base64urlDecode(AUTH_FIXTURE_FOREIGN_SIGNATURE)),
    ).toBe(false);
  });

  test('the fixture signature does not verify for another origin', async () => {
    expect(
      await verifyAuthChallenge(
        { ...fixtureChallenge, origin: 'https://impostor.example.net' },
        base64urlDecode(AUTH_FIXTURE_SIGNATURE),
      ),
    ).toBe(false);
  });

  // A replay fixture is only a replay if the second request is
  // indistinguishable from the first — otherwise it pins a differently
  // shaped request and a server could pass it without spending nonces.
  test('the single-use sequence replays a byte-identical request', () => {
    const [first, second] = authSequenceFixtures.find(
      (f) => f.name === 'auth-nonce-is-single-use',
    )!.steps;
    expect(second.method).toBe(first.method);
    expect(second.path).toBe(first.path);
    expect(second.requestBody).toEqual(first.requestBody);
    expect(first.responseStatus).toBe(200);
    expect(second.responseStatus).toBe(401);
  });

  // The tombstone is only pinned if the same path is read both ways after
  // the delete: hidden by default, returned on request.
  test('the get-record sequence reads a tombstone with and without includeDeleted', () => {
    const [del, hidden, shown] = getRecordSequenceFixtures.find(
      (f) => f.name === 'get-record-after-soft-delete',
    )!.steps;
    expect(del.method).toBe('DELETE');
    expect(hidden.path).toBe(shown.path.replace('?includeDeleted=true', ''));
    expect(hidden.responseStatus).toBe(404);
    expect(shown.responseStatus).toBe(200);
    expect((shown.responseBody as { deletedAt?: string }).deletedAt).toBeDefined();
  });

  test('the unreadable get-record sequence answers the same 404 with and without includeDeleted', () => {
    const [plain, opted] = getRecordSequenceFixtures.find(
      (f) => f.name === 'get-record-after-soft-delete-unreadable',
    )!.steps;
    expect(opted.path).toBe(`${plain.path}?includeDeleted=true`);
    expect(plain.responseStatus).toBe(404);
    expect(opted.responseStatus).toBe(404);
    expect(opted.responseBody).toEqual(plain.responseBody);
  });

  // Internally consistent and still refused: the signature verifies, but
  // the nonce was issued to somebody else.
  test('the wrong-DID fixture carries a signature that genuinely verifies for its DID', async () => {
    const fixture = authTokenFixtures.find(
      (f) => f.name === 'auth-token-rejects-nonce-issued-to-another-did',
    )!;
    const body = fixture.requestBody!;
    expect(body.did).not.toBe(AUTH_FIXTURE_DID);
    expect(
      await verifyAuthChallenge(
        { origin: AUTH_FIXTURE_ORIGIN, did: body.did, nonce: body.nonce },
        base64urlDecode(body.signature),
      ),
    ).toBe(true);
  });

  // Ties the fixture vocabulary to what a client does with it: the codes
  // drive whether the adapter retries, so reconstructing them is the point.
  for (const fixture of authTokenFixtures.filter((f) => f.responseStatus !== 200)) {
    test(`${fixture.name} — reconstructed as a typed handshake error`, async () => {
      mockFetch.mockResolvedValueOnce(
        jsonResponse({ ...DISCOVERY, auth: { methods: ['did-challenge'] } }),
      );
      mockFetch.mockResolvedValueOnce(jsonResponse(challengeFixture.responseBody));
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));
      // A retryable code buys one more handshake before it gives up.
      mockFetch.mockResolvedValueOnce(jsonResponse(challengeFixture.responseBody));
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));

      const credential = didCredentialFromKeypair(await generateDidKeypair());
      const err = await APIAdapter.open({ url: BASE_URL, credential }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(APIAdapterHandshakeError);
      expect((err as APIAdapterHandshakeError).code).toBe(
        (fixture.responseBody as WireAuthError).error.code,
      );
    });
  }

  describe('a delegated handshake', () => {
    const delegatedFixture = authTokenFixtures.find(
      (f) => f.name === 'auth-token-issues-delegated-token',
    )!;
    const DELEGATED_DISCOVERY = {
      ...DISCOVERY,
      auth: { methods: ['did-challenge'], delegations: ['ucan/dlg@1.0.0'] },
    };
    const delegatedCredential = async () => ({
      ...didCredentialFromKeypair(await generateDidKeypair()),
      delegationChain: [base64urlDecode(AUTH_FIXTURE_DELEGATION)],
    });
    // The fixture's session, issued to this test's own key rather than the fixture DID.
    const sessionFor = (did: string, subjectId = AUTH_FIXTURE_SUBJECT_DID) => ({
      ...(delegatedFixture.responseBody as object),
      principalId: did,
      subjectId,
    });

    test('sends the chain as the fixture documents it', async () => {
      const credential = await delegatedCredential();
      mockFetch.mockResolvedValueOnce(jsonResponse(DELEGATED_DISCOVERY));
      mockFetch.mockResolvedValueOnce(jsonResponse(challengeFixture.responseBody));
      mockFetch.mockResolvedValueOnce(jsonResponse(sessionFor(credential.did)));

      await APIAdapter.open({ url: BASE_URL, credential });
      const [, tokenInit] = mockFetch.mock.calls[2] as [string, RequestInit];
      const sent = JSON.parse(tokenInit.body as string) as Record<string, unknown>;
      expect(Object.keys(sent).sort()).toEqual(Object.keys(delegatedFixture.requestBody!).sort());
      expect(sent.delegationChain).toEqual(delegatedFixture.requestBody!.delegationChain);
    });

    test('is refused before signing by a server that does not advertise it', async () => {
      mockFetch.mockResolvedValueOnce(
        jsonResponse({ ...DISCOVERY, auth: { methods: ['did-challenge'] } }),
      );
      const err = await APIAdapter.open({
        url: BASE_URL,
        credential: await delegatedCredential(),
      }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(APIAdapterAuthUnsupportedError);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    test('refuses a session that ignored the chain', async () => {
      const credential = await delegatedCredential();
      mockFetch.mockResolvedValueOnce(jsonResponse(DELEGATED_DISCOVERY));
      mockFetch.mockResolvedValueOnce(jsonResponse(challengeFixture.responseBody));
      mockFetch.mockResolvedValueOnce(jsonResponse(sessionFor(credential.did, credential.did)));
      const err = await APIAdapter.open({ url: BASE_URL, credential }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(APIAdapterError);
      expect(err).not.toBeInstanceOf(APIAdapterHandshakeError);
    });
  });

  test('APIAdapter performs the documented handshake and uses the token it earns', async () => {
    const credential = didCredentialFromKeypair(await generateDidKeypair());

    mockFetch.mockResolvedValueOnce(
      jsonResponse({ ...DISCOVERY, auth: { methods: ['did-challenge'] } }),
    );
    mockFetch.mockResolvedValueOnce(jsonResponse(challengeFixture.responseBody));
    mockFetch.mockResolvedValueOnce(jsonResponse(tokenFixture.responseBody));

    const adapter = await APIAdapter.open({ url: BASE_URL, credential });

    const [challengeUrl, challengeInit] = mockFetch.mock.calls[1] as [string, RequestInit];
    expect(challengeUrl).toBe(`${BASE_URL}${challengeFixture.path}`);
    expect(challengeInit.method).toBe(challengeFixture.method);
    expect(JSON.parse(challengeInit.body as string)).toEqual({ did: credential.did });

    const [tokenUrl, tokenInit] = mockFetch.mock.calls[2] as [string, RequestInit];
    expect(tokenUrl).toBe(`${BASE_URL}${tokenFixture.path}`);
    expect(tokenInit.method).toBe(tokenFixture.method);
    const sent = JSON.parse(tokenInit.body as string) as Record<string, string>;
    expect(sent.did).toBe(credential.did);
    expect(sent.nonce).toBe(AUTH_FIXTURE_NONCE);
    // The adapter signs with its own key, so what is pinned is that the
    // signature it sends verifies for the challenge it was answering.
    expect(
      await verifyAuthChallenge(
        { origin: BASE_URL, did: credential.did, nonce: AUTH_FIXTURE_NONCE },
        base64urlDecode(sent.signature),
      ),
    ).toBe(true);

    mockFetch.mockResolvedValueOnce(jsonResponse([]));
    await adapter.listTypes();
    const [, init] = mockFetch.mock.lastCall as [string, RequestInit];
    expect((init.headers as Record<string, string>)['Authorization']).toBe(
      `Bearer ${(tokenFixture.responseBody as { token: string }).token}`,
    );
  });
});

describe('createRecord fixtures', () => {
  for (const fixture of createRecordFixtures) {
    test(fixture.name, async () => {
      const adapter = await openAdapter();
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));

      const { createdAt, updatedAt, deletedAt, unlistedAt, ...req } = fixture.requestBody!;
      await adapter.createRecord({
        ...req,
        createdAt: new Date(createdAt),
        updatedAt: new Date(updatedAt),
        ...(deletedAt !== undefined && { deletedAt: new Date(deletedAt) }),
        ...(unlistedAt !== undefined && { unlistedAt: new Date(unlistedAt) }),
      });

      const [url, init] = mockFetch.mock.lastCall as [string, RequestInit];
      expect(url).toBe(`${BASE_URL}${fixture.path}`);
      expect(init.method).toBe(fixture.method);
      expect(JSON.parse(init.body as string)).toEqual(fixture.requestBody);
    });
  }
});

describe('queryRecords fixtures', () => {
  // A fixture's request is one any client may send; APIAdapter sends the
  // same query with Stack's defaults resolved.
  const fixtureQuery = (path: string): DeepReadonly<PlainQuery> =>
    resolveQuery(parseQueryParams(new URL(`${BASE_URL}${path}`)));
  const sentQuery = (url: string): PlainQuery => {
    expect(new URL(url).pathname).toBe('/records');
    return parseQueryParams(new URL(url));
  };

  const NATIVE_ONLY_DISCOVERY = {
    ...DISCOVERY,
    capabilities: {
      ...DISCOVERY.capabilities,
      filter: { ...DISCOVERY.capabilities.filter, content: 'none' },
    },
  };

  for (const fixture of queryRecordsFixtures.filter((f) => f.method === 'POST')) {
    test(fixture.name, async () => {
      const adapter = await openAdapter();
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));

      const query = resolveQuery(fixture.requestBody as PlainQuery);
      const result = await adapter.queryRecords(query);

      const [url, init] = mockFetch.mock.lastCall as [string, RequestInit];
      expect(url).toBe(`${BASE_URL}${fixture.path}`);
      expect(init.method).toBe(fixture.method);
      expect(JSON.parse(init.body as string)).toEqual(query);
      expect(result.records.map((r) => r.id)).toEqual(
        fixture.responseBody!.records.map((r) => r.id),
      );
      // The cursor survives even when the page is empty — it is the only
      // end-of-results signal, and dropping it would truncate the walk.
      expect(result.cursor).toBe(fixture.responseBody!.cursor);
    });
  }

  test('query-get-sorts-by-a-content-field', async () => {
    const fixture = queryRecordsFixtures.find(
      (f) => f.name === 'query-get-sorts-by-a-content-field',
    )!;
    mockFetch.mockResolvedValueOnce(jsonResponse(NATIVE_ONLY_DISCOVERY));
    const adapter = await APIAdapter.open({ url: BASE_URL });
    mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));

    await adapter.queryRecords(
      resolveQuery({ sort: { contentField: 'publishedAt', direction: 'asc' } }),
    );

    const [url, init] = mockFetch.mock.lastCall as [string, RequestInit];
    expect(sentQuery(url)).toEqual(fixtureQuery(fixture.path));
    expect(init.method).toBe('GET');
  });

  test('query-get-records-uses-the-same-envelope', async () => {
    const fixture = queryRecordsFixtures.find(
      (f) => f.name === 'query-get-records-uses-the-same-envelope',
    )!;
    mockFetch.mockResolvedValueOnce(jsonResponse(NATIVE_ONLY_DISCOVERY));
    const adapter = await APIAdapter.open({ url: BASE_URL });
    mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));

    const result = await adapter.queryRecords(
      resolveQuery({
        filter: { typeId: 'com.example/note@1' },
        limit: 2,
      }),
    );

    const [url, init] = mockFetch.mock.lastCall as [string, RequestInit];
    expect(sentQuery(url)).toEqual(fixtureQuery(fixture.path));
    expect(init.method).toBe('GET');
    expect(result.records).toEqual([]);
    expect(result.cursor).toBe(fixture.responseBody!.cursor);
  });

  // A client that dropped one of these parameters would silently widen the
  // query rather than fail: for a relationship, the target kind is implied
  // by which parameters appear.
  for (const [name, filter] of [
    ['query-by-type-family', { baseId: ['com.example/note', 'com.example/memo'] as string[] }],
    [
      'query-related-to-record-target',
      {
        relatedTo: {
          label: 'series',
          target: { kind: 'record' as const, recordId: '1hk153x00001' },
        },
      },
    ],
    [
      'query-related-to-entity-target',
      { relatedTo: { target: { kind: 'entity' as const, entityId: 'did:key:z6MkAlice' } } },
    ],
    [
      'query-related-to-external-namespace',
      { relatedTo: { target: { kind: 'external' as const, ns: 'atproto' } } },
    ],
    [
      'query-attachment-label-and-file',
      {
        attachment: {
          label: 'cover',
          fileId: '933f0f80dc48c9e7d885c2f665caca88a709dbbba35e93a17c2cc30ebb963f0d',
        },
      },
    ],
    [
      'query-references-file',
      { referencesFileId: '933f0f80dc48c9e7d885c2f665caca88a709dbbba35e93a17c2cc30ebb963f0d' },
    ],
  ] as const) {
    test(name, async () => {
      const fixture = queryRecordsFixtures.find((f) => f.name === name)!;
      mockFetch.mockResolvedValueOnce(jsonResponse(NATIVE_ONLY_DISCOVERY));
      const adapter = await APIAdapter.open({ url: BASE_URL });
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));

      await adapter.queryRecords(resolveQuery({ filter }));

      const [url, init] = mockFetch.mock.lastCall as [string, RequestInit];
      expect(sentQuery(url)).toEqual(fixtureQuery(fixture.path));
      expect(init.method).toBe('GET');
    });
  }
});

describe('patchContent fixtures', () => {
  for (const fixture of patchContentFixtures) {
    test(fixture.name, async () => {
      const adapter = await openAdapter();
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));

      const result = await adapter.patchContent(
        idFromPath(fixture.path),
        fixture.requestBody as Record<string, unknown>,
      );

      const [url, init] = mockFetch.mock.lastCall as [string, RequestInit];
      expect(url).toBe(`${BASE_URL}${fixture.path}`);
      expect(init.method).toBe(fixture.method);
      // The wire body is the bare patch — never typeId, version, or updatedAt.
      expect(JSON.parse(init.body as string)).toEqual(fixture.requestBody);
      expect(result.content).toEqual(fixture.responseBody!.content);
      expect(result.version).toBe(fixture.responseBody!.version);
    });
  }
});

describe('deleteRecord fixtures', () => {
  for (const fixture of deleteRecordFixtures) {
    test(fixture.name, async () => {
      const adapter = await openAdapter();
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));

      const purge = fixture.path.includes('purge=true');
      const result = await adapter.deleteRecord(idFromPath(fixture.path), { purge });

      const [url, init] = mockFetch.mock.lastCall as [string, RequestInit];
      expect(url).toBe(`${BASE_URL}${fixture.path}`);
      expect(init.method).toBe(fixture.method);
      // A soft delete answers with the version it produced; a purge
      // answers with the record it destroyed, which is where a client
      // reads the files the purge stranded.
      expect(result!.id).toBe(fixture.responseBody!.id);
      if (!purge) expect(result!.deletedAt).toBeInstanceOf(Date);
    });
  }
});

describe('undeleteRecord fixtures', () => {
  for (const fixture of undeleteRecordFixtures) {
    test(fixture.name, async () => {
      const adapter = await openAdapter();
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));

      const result = await adapter.undeleteRecord(idFromPath(fixture.path));

      const [url, init] = mockFetch.mock.lastCall as [string, RequestInit];
      expect(url).toBe(`${BASE_URL}${fixture.path}`);
      expect(init.method).toBe(fixture.method);
      expect(result.deletedAt).toBeUndefined();
    });
  }
});

/** The If-Match a fixture sends, as the ifVersion that produces it. */
const ifVersionOf = (fixture: { requestHeaders?: Record<string, string> }) => {
  const ifMatch = fixture.requestHeaders?.['If-Match'];
  return ifMatch ? { ifVersion: Number(ifMatch.replace(/"/g, '')) } : {};
};

/** A fixture's If-Match, sent exactly when the fixture sends one. */
const expectIfMatchOf = (
  fixture: { requestHeaders?: Record<string, string> },
  init: RequestInit,
) => {
  expect((init.headers as Record<string, string>)['If-Match']).toBe(
    fixture.requestHeaders?.['If-Match'],
  );
};

describe('editAssociations fixtures', () => {
  for (const fixture of editAssociationsFixtures) {
    test(fixture.name, async () => {
      const adapter = await openAdapter();
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));

      const result = await adapter.editAssociations(
        idFromPath(fixture.path),
        (fixture.requestBody as { changes: AssociationEdit[] }).changes,
        ifVersionOf(fixture),
      );

      const [url, init] = mockFetch.mock.lastCall as [string, RequestInit];
      expect(url).toBe(`${BASE_URL}${fixture.path}`);
      expect(init.method).toBe(fixture.method);
      expect(JSON.parse(init.body as string)).toEqual(fixture.requestBody);
      expect(result.version).toBe(fixture.responseBody!.version);
      expectIfMatchOf(fixture, init);
    });
  }
});

describe('setAssociations fixtures', () => {
  for (const fixture of setAssociationsFixtures) {
    test(fixture.name, async () => {
      const adapter = await openAdapter();
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));

      const result = await adapter.setAssociations(
        idFromPath(fixture.path),
        fixture.requestBody!.associations as never,
        ifVersionOf(fixture),
      );

      const [url, init] = mockFetch.mock.lastCall as [string, RequestInit];
      expect(url).toBe(`${BASE_URL}${fixture.path}`);
      expect(init.method).toBe(fixture.method);
      expect(JSON.parse(init.body as string)).toEqual(fixture.requestBody);
      expect(result.associations).toEqual(fixture.responseBody!.associations);
      expectIfMatchOf(fixture, init);
    });
  }
});

describe('editAccess fixtures', () => {
  for (const fixture of editAccessFixtures) {
    test(fixture.name, async () => {
      const adapter = await openAdapter();
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));

      const result = await adapter.editAccess(
        idFromPath(fixture.path),
        (fixture.requestBody as { changes: AssociationEdit[] }).changes,
      );

      const [url, init] = mockFetch.mock.lastCall as [string, RequestInit];
      expect(url).toBe(`${BASE_URL}${fixture.path}`);
      expect(init.method).toBe(fixture.method);
      expect(JSON.parse(init.body as string)).toEqual(fixture.requestBody);
      expect(result.permissions).toEqual(fixture.responseBody!.permissions);
      expectIfMatchOf(fixture, init);
    });
  }
});

describe('setAccess fixtures', () => {
  for (const fixture of setAccessFixtures) {
    test(fixture.name, async () => {
      const adapter = await openAdapter();
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));

      const result = await adapter.setAccess(
        idFromPath(fixture.path),
        fixture.requestBody!.permissions as never,
      );

      const [url, init] = mockFetch.mock.lastCall as [string, RequestInit];
      expect(url).toBe(`${BASE_URL}${fixture.path}`);
      expect(init.method).toBe(fixture.method);
      expect(JSON.parse(init.body as string)).toEqual(fixture.requestBody);
      expect(result.permissions).toEqual(fixture.responseBody!.permissions);
    });
  }
});

describe('setUnlisted fixtures', () => {
  for (const fixture of setUnlistedFixtures) {
    test(fixture.name, async () => {
      const adapter = await openAdapter();
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));

      const result = await adapter.setUnlisted(
        idFromPath(fixture.path),
        fixture.requestBody!.unlisted,
      );

      const [url, init] = mockFetch.mock.lastCall as [string, RequestInit];
      expect(url).toBe(`${BASE_URL}${fixture.path}`);
      expect(init.method).toBe(fixture.method);
      expect(JSON.parse(init.body as string)).toEqual(fixture.requestBody);
      expect(result.unlistedAt).toEqual(
        fixture.responseBody!.unlistedAt ? new Date(fixture.responseBody!.unlistedAt) : undefined,
      );
    });
  }
});

describe('setParent fixtures', () => {
  for (const fixture of setParentFixtures) {
    test(fixture.name, async () => {
      const adapter = await openAdapter();
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));

      const result = await adapter.setParent(
        idFromPath(fixture.path),
        fixture.requestBody!.parentId,
      );

      const [url, init] = mockFetch.mock.lastCall as [string, RequestInit];
      expect(url).toBe(`${BASE_URL}${fixture.path}`);
      expect(init.method).toBe(fixture.method);
      expect(JSON.parse(init.body as string)).toEqual(fixture.requestBody);
      expect(result.parentId).toBe(fixture.responseBody!.parentId);
    });
  }
});

describe('getVersions fixtures', () => {
  for (const fixture of getVersionsFixtures) {
    test(fixture.name, async () => {
      const adapter = await openAdapter();
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));
      // A fixture whose page reports a cursor documents one page of a
      // longer history, so the adapter asks again; the second page is the end.
      if (fixture.responseBody!.cursor !== null) {
        mockFetch.mockResolvedValueOnce(jsonResponse({ versions: [], cursor: null }));
      }

      const query = new URL(`${BASE_URL}${fixture.path}`).searchParams;
      const beforeVersion = query.get('beforeVersion');
      const limit = query.get('limit');
      const result = await adapter.getVersions(idFromPath(fixture.path), {
        ...(beforeVersion !== null && { beforeVersion: Number(beforeVersion) }),
        ...(limit !== null && { limit: Number(limit) }),
      });

      const [url, init] = mockFetch.mock.calls[1] as [string, RequestInit];
      expect(url).toBe(`${BASE_URL}${fixture.path}`);
      expect(init.method).toBe(fixture.method);
      const documented = fixture.responseBody!.versions;
      expect(result.map((v) => v.version)).toEqual(documented.map((v) => v.version));
      expect(result[0].content).toEqual(documented[0].content);
    });
  }
});

describe('getVersion fixtures', () => {
  for (const fixture of getVersionFixtures) {
    test(fixture.name, async () => {
      const adapter = await openAdapter();
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));

      const [id, , version] = fixture.path.split('/').slice(2);
      const result = await adapter.getVersion(id, Number(version));

      const [url, init] = mockFetch.mock.lastCall as [string, RequestInit];
      expect(url).toBe(`${BASE_URL}${fixture.path}`);
      expect(init.method).toBe(fixture.method);
      expect(result?.content).toEqual(fixture.responseBody!.content);
    });
  }
});

// A mocked transport cannot observe the server writing a snapshot; that is
// the sequence's obligation on a server. What it pins here is that every
// step goes out as documented and each history read parses.
describe('getVersions sequence fixtures', () => {
  for (const sequence of getVersionsSequenceFixtures) {
    test(sequence.name, async () => {
      const adapter = await openAdapter();

      for (const step of sequence.steps) {
        mockFetch.mockResolvedValueOnce(jsonResponse(step.responseBody, step.responseStatus));
        const id = idFromPath(step.path);

        if (step.method === 'GET') {
          const result = await adapter.getVersions(id);
          const documented = (step.responseBody as WireVersionsResponse).versions;
          expect(
            result.map((v) => v.version),
            step.name,
          ).toEqual(documented.map((v) => v.version));
          // A snapshot never captures an association set, so neither the
          // fixture nor what the adapter parses out of it may name one.
          for (const version of result) expect(Object.keys(version)).not.toContain('associations');
        } else if (step.path.endsWith('/associations')) {
          const { changes } = step.requestBody as { changes: AssociationEdit[] };
          await adapter.editAssociations(id, changes);
        } else if (step.path.endsWith('/migrate')) {
          const { toTypeId, content } = step.requestBody as {
            toTypeId: string;
            content: Record<string, unknown>;
          };
          await adapter.commitMigration(id, toTypeId, content);
        } else {
          await adapter.restoreVersion(id, Number(step.path.split('/').pop()));
        }

        const [url, init] = mockFetch.mock.lastCall as [string, RequestInit];
        expect(url, step.name).toBe(`${BASE_URL}${step.path}`);
        expect(init.method, step.name).toBe(step.method);
      }
    });
  }
});

describe('restoreVersion fixtures', () => {
  for (const fixture of restoreVersionFixtures) {
    test(fixture.name, async () => {
      const adapter = await openAdapter();
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));

      const version = Number(fixture.path.split('/').pop());
      const result = await adapter.restoreVersion(idFromPath(fixture.path), version);

      const [url, init] = mockFetch.mock.lastCall as [string, RequestInit];
      expect(url).toBe(`${BASE_URL}${fixture.path}`);
      expect(init.method).toBe(fixture.method);
      expect(result.content).toEqual(fixture.responseBody!.content);
      expect(result.parentId).toBe(fixture.responseBody!.parentId);
    });
  }
});

describe('getJournal fixtures', () => {
  for (const fixture of getJournalFixtures) {
    test(fixture.name, async () => {
      const adapter = await openAdapter();
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));
      // A fixture whose page reports a cursor documents one page of a
      // longer log, so the adapter asks again; the second page is the
      // end, which is what lets the documented page be asserted alone.
      if (fixture.responseBody!.cursor !== null) {
        mockFetch.mockResolvedValueOnce(jsonResponse({ entries: [], cursor: null }));
      }

      const query = new URL(`${BASE_URL}${fixture.path}`).searchParams;
      const afterSeq = query.get('afterSeq');
      const limit = query.get('limit');
      const log = await adapter.getJournal(idFromPath(fixture.path), {
        ...(afterSeq !== null && { afterSeq: Number(afterSeq) }),
        ...(limit !== null && { limit: Number(limit) }),
      });

      const [url, init] = mockFetch.mock.calls[1] as [string, RequestInit];
      expect(url).toBe(`${BASE_URL}${fixture.path}`);
      expect(init.method).toBe(fixture.method);
      const documented = fixture.responseBody!.entries;
      expect(log.slice(0, documented.length).map((e) => e.seq)).toEqual(
        documented.map((e) => e.seq),
      );
      // `at` is the entry's own append time, decoded like every other wire date.
      expect(log[0]?.at.toISOString()).toBe(documented[0].at);
      for (const [i, entry] of documented.entries()) {
        // Presence, not value: `null` is the root here and must survive.
        expect('previousParentId' in log[i]).toBe('previousParentId' in entry);
        expect(log[i].previousParentId).toBe(entry.previousParentId);
        expect(log[i].associations).toEqual(entry.associations);
      }
    });
  }
});

// -------------------------------------------------------
// Blobs — listed for the owner acting alone, paged by fileId.
// -------------------------------------------------------

describe('listBlobs fixtures', () => {
  const openWithBlobs = (): Promise<APIAdapter> =>
    openDiscovered({ ...DISCOVERY, blobs: { list: true } }, { token: undefined });

  for (const fixture of listBlobsFixtures) {
    test(fixture.name, async () => {
      const adapter = await openWithBlobs();
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));
      const limit = new URL(`${BASE_URL}${fixture.path}`).searchParams.get('limit');
      const attempt = adapter.listBlobs!(limit === null ? {} : { limit: Number(limit) });

      const body = fixture.responseBody!;
      if ('error' in body) {
        await expect(attempt).rejects.toBeInstanceOf(StackPermissionError);
      } else {
        const blobs = await attempt;
        expect(blobs.map((b) => b.fileId)).toEqual(body.blobs.map((b) => b.fileId));
        expect(blobs.map((b) => b.modifiedAt.toISOString())).toEqual(
          body.blobs.map((b) => b.modifiedAt),
        );
      }
      const [url, init] = mockFetch.mock.calls[1] as [string, RequestInit];
      expect(url).toBe(`${BASE_URL}${fixture.path}`);
      expect(init.method).toBe(fixture.method);
    });
  }
});

describe('head fixtures', () => {
  for (const fixture of getHeadFixtures) {
    test(fixture.name, async () => {
      const adapter = await openDiscovered(
        { ...DISCOVERY, head: { read: true } },
        { token: undefined },
      );
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));
      const body = fixture.responseBody!;
      if ('error' in body) {
        await expect(adapter.head!()).rejects.toBeInstanceOf(StackPermissionError);
      } else {
        expect(await adapter.head!()).toBe(body.head);
      }
      const [url, init] = mockFetch.mock.calls[1] as [string, RequestInit];
      expect(url).toBe(`${BASE_URL}${fixture.path}`);
      expect(init.method).toBe(fixture.method);
    });
  }
});

describe('roster fixtures', () => {
  for (const fixture of getRosterFixtures) {
    test(fixture.name, async () => {
      const adapter = await openAdapter();
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));
      const roster = await adapter.getStackRoster();

      const body = fixture.responseBody!;
      if ('error' in body) {
        expect(roster).toBeNull();
      } else {
        expect(serializeRecord(roster!)).toEqual(body);
      }
      const [url, init] = mockFetch.mock.calls[1] as [string, RequestInit];
      expect(url).toBe(`${BASE_URL}${fixture.path}`);
      expect(init.method).toBe(fixture.method);
    });
  }

  // A member's session cannot read `_config`, so the server is asked.
  test('a Stack over APIAdapter answers from GET /roster', async () => {
    const adapter = await openAdapter();
    const found = getRosterFixtures.find((f) => f.name === 'get-roster-found')!;
    const host = await MemoryAdapter.open({ ownerEntityId: DISCOVERY.ownerEntityId });
    await Stack.open(host);
    mockFetch.mockImplementation(async (url: string) => {
      const path = decodeURIComponent(url.slice(BASE_URL.length));
      if (path === '/roster') return jsonResponse(found.responseBody);
      const type = path.startsWith('/types/') && (await host.getType(path.slice(7)));
      return type ? jsonResponse(serializeType(type)) : jsonResponse(undefined, 404);
    });
    const roster = await (await Stack.open(adapter)).getStackRoster();
    expect(serializeRecord(roster!)).toEqual(found.responseBody);
  });
});

describe('governance log fixtures', () => {
  for (const fixture of getGovernanceLogFixtures) {
    test(fixture.name, async () => {
      const adapter = await openAdapter();
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));
      const query = parseGovernanceLogParams(new URL(`${BASE_URL}${fixture.path}`));
      const attempt = adapter.getGovernanceLog(query);

      const body = fixture.responseBody!;
      if ('error' in body) {
        const refusal = {
          400: StackBadRequestError,
          403: StackPermissionError,
          404: StackNotFoundError,
        }[fixture.responseStatus]!;
        await expect(attempt).rejects.toThrow(refusal);
      } else {
        const { entries, cursor } = await attempt;
        expect(entries.map(serializeGovernanceLogEntry)).toEqual(body.entries);
        expect(cursor).toBe(body.cursor);
      }
      const [url, init] = mockFetch.mock.calls[1] as [string, RequestInit];
      expect(url).toBe(`${BASE_URL}${fixture.path}`);
      expect(init.method).toBe(fixture.method);
    });
  }
});

describe('succeed fixtures', () => {
  // succeed() always sends a delegationChain, so a body without one is a
  // server's to refuse and no client call can originate it.
  for (const fixture of succeedFixtures.filter((f) => f.requestBody!.delegationChain)) {
    test(fixture.name, async () => {
      const adapter = await openAdapter();
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));

      const attempt = adapter.succeed(fixture.requestBody!.delegationChain!.map(base64urlDecode));
      const body = fixture.responseBody;
      if (body === undefined) {
        await expect(attempt).rejects.toThrow(APIAdapterAuthError);
      } else if ('error' in body) {
        const refusal = {
          401: DelegationRefusedError,
          409: StackConflictError,
          422: StackValidationError,
        }[fixture.responseStatus]!;
        await expect(attempt).rejects.toThrow(refusal);
        await expect(attempt).rejects.toThrow(body.error.message);
      } else {
        expect(await attempt).toEqual(body);
      }

      const [url, init] = mockFetch.mock.lastCall as [string, RequestInit];
      expect(url).toBe(`${BASE_URL}${fixture.path}`);
      expect(init.method).toBe(fixture.method);
      expect(JSON.parse(init.body as string)).toEqual(fixture.requestBody);
    });
  }
});

describe('commitMigration fixtures', () => {
  for (const fixture of commitMigrationFixtures) {
    test(fixture.name, async () => {
      const adapter = await openAdapter();
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));

      const { toTypeId, content } = fixture.requestBody!;
      const result = await adapter.commitMigration(idFromPath(fixture.path), toTypeId, content);

      const [url, init] = mockFetch.mock.lastCall as [string, RequestInit];
      expect(url).toBe(`${BASE_URL}${fixture.path}`);
      expect(init.method).toBe(fixture.method);
      expect(JSON.parse(init.body as string)).toEqual(fixture.requestBody);
      expect(result.typeId).toBe(fixture.responseBody!.typeId);
    });
  }
});

// -------------------------------------------------------
// Install requests — the manifest travels as given, and the key never
// travels at all: it is the session's.
// -------------------------------------------------------

describe('install request fixtures', () => {
  const openWithInstalls = (): Promise<APIAdapter> =>
    openDiscovered({ ...DISCOVERY, installs: { requests: true } }, { token: undefined });

  for (const fixture of installRequestFixtures) {
    test(fixture.name, async () => {
      const adapter = await openWithInstalls();
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));

      const attempt = adapter.requestInstall!(fixture.requestBody!.manifest);
      const body = fixture.responseBody!;
      if ('error' in body) {
        await expect(attempt).rejects.toBeInstanceOf(
          ERROR_CLASS_FOR_CODE[body.error.code as never],
        );
      } else if (body.status === 'installed') {
        const result = await attempt;
        expect(result.status).toBe('installed');
        expect(result.status === 'installed' && result.install.content).toEqual(
          body.install.content,
        );
      } else {
        expect(await attempt).toEqual({ status: 'pending' });
      }

      const [url, init] = mockFetch.mock.lastCall as [string, RequestInit];
      expect(url).toBe(`${BASE_URL}${fixture.path}`);
      expect(init.method).toBe(fixture.method);
      expect(JSON.parse(init.body as string)).toEqual(fixture.requestBody);
    });
  }

  test('has no requestInstall() when the server advertises no install requests', async () => {
    const adapter = await openAdapter();
    expect(adapter.requestInstall).toBeUndefined();
  });
});

// -------------------------------------------------------
// Error responses — pins that APIAdapter reconstructs the documented
// core error class from each fixture's wire error body.
// -------------------------------------------------------

const ERROR_CLASS_FOR_CODE = {
  permission: StackPermissionError,
  not_found: StackNotFoundError,
  conflict: StackConflictError,
  validation: StackValidationError,
  bad_request: StackBadRequestError,
  version_conflict: StackVersionConflictError,
  schema_drift: StackSchemaDriftError,
  payload_too_large: StackPayloadTooLargeError,
  timeout: StackTimeoutError,
} as const;

/**
 * Fixtures no conformant client can originate: `QuerySort` is a union, so
 * a request naming both sort parameters is unrepresentable before it ever
 * reaches the wire, and APIAdapter never sends a name the wire does not
 * define. The rules are a server's to enforce, and the fixtures exist for
 * server implementations to test against.
 */
const SERVER_ONLY_ERROR_FIXTURES = new Set([
  'error-bad-request-both-sort-parameters',
  'error-bad-request-unknown-query-param',
  'error-bad-request-non-boolean-param',
  'error-bad-request-unknown-query-body-key',
  'error-bad-request-unknown-record-key',
  'error-bad-request-unknown-grantee-key',
  'error-bad-request-edit-associations-repoint',
  'error-bad-request-non-boolean-purge',
  'error-bad-request-unknown-auth-token-key',
]);

describe('error response fixtures', () => {
  for (const fixture of errorResponseFixtures.filter(
    (f) => !SERVER_ONLY_ERROR_FIXTURES.has(f.name),
  )) {
    test(fixture.name, async () => {
      const adapter = await openAdapter();
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));

      const dispatch = (): Promise<unknown> => {
        if (fixture.method === 'POST' && fixture.path === '/records') {
          const body = fixture.requestBody as Record<string, unknown>;
          return adapter.createRecord({
            id: body.id as string,
            typeId: body.typeId as string,
            createdAt: new Date(body.createdAt as string),
            updatedAt: new Date(body.updatedAt as string),
            content: body.content as Record<string, unknown>,
            version: body.version as number,
          });
        }
        if (fixture.method === 'POST' && fixture.path === '/records/query') {
          // Malformed on purpose, so it skips resolveQuery()'s shape checks
          // to reach the server whose refusal this fixture pins.
          return adapter.queryRecords({
            ...resolveQuery({}),
            ...(fixture.requestBody as Partial<AdapterQuery>),
          });
        }
        if (fixture.method === 'POST' && fixture.path === '/types') {
          const { createdAt, ...rest } = fixture.requestBody as Record<string, unknown>;
          return adapter.saveType({
            ...(rest as Omit<StackType, 'createdAt'>),
            createdAt: new Date(createdAt as string),
          });
        }
        if (fixture.method === 'POST' && fixture.path.endsWith('/permissions')) {
          return adapter.editAccess(
            idFromPath(fixture.path),
            (fixture.requestBody as { changes: AssociationEdit[] }).changes,
            ifVersionOf(fixture),
          );
        }
        if (fixture.method === 'PUT' && fixture.path.endsWith('/permissions')) {
          return adapter.setAccess(
            idFromPath(fixture.path),
            (fixture.requestBody as { permissions: never[] }).permissions,
            ifVersionOf(fixture),
          );
        }
        if (fixture.method === 'PUT' && fixture.path.endsWith('/associations')) {
          return adapter.setAssociations(
            idFromPath(fixture.path),
            (fixture.requestBody as { associations: never[] }).associations,
            ifVersionOf(fixture),
          );
        }
        if (fixture.method === 'PUT' && fixture.path.endsWith('/parent')) {
          return adapter.setParent(
            idFromPath(fixture.path),
            (fixture.requestBody as { parentId: string | null }).parentId,
            ifVersionOf(fixture),
          );
        }
        if (fixture.method === 'POST' && fixture.path.includes('/restore/')) {
          const version = Number(fixture.path.split('/').pop());
          return adapter.restoreVersion(idFromPath(fixture.path), version);
        }
        if (fixture.method === 'GET' && fixture.path.endsWith('/versions')) {
          return adapter.getVersions(idFromPath(fixture.path));
        }
        if (fixture.method === 'GET' && fixture.path.endsWith('/journal')) {
          return adapter.getJournal(idFromPath(fixture.path));
        }
        if (fixture.method === 'DELETE') {
          return adapter.deleteRecord(idFromPath(fixture.path));
        }
        if (fixture.method === 'PATCH' && fixture.path.endsWith('/content')) {
          return adapter.patchContent(
            idFromPath(fixture.path),
            fixture.requestBody as Record<string, unknown>,
            ifVersionOf(fixture),
          );
        }
        if (fixture.method === 'POST' && fixture.path.endsWith('/migrate')) {
          const { toTypeId, content } = fixture.requestBody as {
            toTypeId: string;
            content: Record<string, unknown>;
          };
          return adapter.commitMigration(idFromPath(fixture.path), toTypeId, content);
        }
        throw new Error(`no dispatch wired for error fixture "${fixture.name}"`);
      };

      // 401 (error-unauthorized-anonymous) carries no wire error body, so it can't be
      // routed through the code->class map below; APIAdapter reconstructs it from status
      // alone as APIAdapterAuthError.
      if (fixture.responseStatus === 401) {
        await expect(dispatch()).rejects.toThrow(APIAdapterAuthError);
      } else {
        const code = (
          fixture.responseBody as { error: { code: keyof typeof ERROR_CLASS_FOR_CODE } }
        ).error.code;
        await expect(dispatch()).rejects.toThrow(ERROR_CLASS_FOR_CODE[code]);
      }

      const [url, init] = mockFetch.mock.lastCall as [string, RequestInit];
      expect(url).toBe(`${BASE_URL}${fixture.path}`);
      expect(init.method).toBe(fixture.method);
      if (fixture.requestHeaders) {
        const headers = init.headers as Record<string, string>;
        for (const [key, value] of Object.entries(fixture.requestHeaders)) {
          expect(headers[key]).toBe(value);
        }
      }
    });
  }
});

// -------------------------------------------------------
// Attachment upload fixtures. Only fixtures with a Content-Type header
// are dispatched here: putAttachmentWithMetadata()'s mimeType is
// required, so the "header omitted" fixture documents the raw wire
// contract for non-SDK callers only.
// -------------------------------------------------------

describe('attachment upload fixtures', () => {
  for (const fixture of attachmentUploadFixtures) {
    const contentType = fixture.requestHeaders['Content-Type'];
    if (!contentType) continue;

    test(fixture.name, async () => {
      const adapter = await openAdapter();
      mockFetch.mockResolvedValueOnce(jsonResponse(fixture.responseBody, fixture.responseStatus));

      const disposition = fixture.requestHeaders['Content-Disposition'];
      const filenameMatch = disposition?.match(/filename\*=UTF-8''(.+)$/);
      const filename = filenameMatch ? decodeURIComponent(filenameMatch[1]) : undefined;
      const data = new Uint8Array(fixture.requestBodyBytes);

      const dispatch = () =>
        adapter.putAttachmentWithMetadata(data, {
          mimeType: contentType,
          filename,
          appId: fixture.appId,
        });

      if (fixture.responseStatus >= 400) {
        const code = (
          fixture.responseBody as { error: { code: keyof typeof ERROR_CLASS_FOR_CODE } }
        ).error.code;
        await expect(dispatch()).rejects.toThrow(ERROR_CLASS_FOR_CODE[code]);
      } else {
        const record = await dispatch();
        const expectedFileId = (fixture.responseBody as unknown as { content: { fileId: string } })
          .content.fileId;
        expect(record.content.fileId).toBe(expectedFileId);
      }

      const [url, init] = mockFetch.mock.lastCall as [string, RequestInit];
      const query = fixture.appId ? `?${new URLSearchParams({ appId: fixture.appId })}` : '';
      expect(url).toBe(`${BASE_URL}/attachments${query}`);
      expect(init.method).toBe('POST');
      const headers = init.headers as Record<string, string>;
      expect(headers['Content-Type']).toBe(contentType);
      if (disposition) expect(headers['Content-Disposition']).toBe(disposition);
    });
  }
});
