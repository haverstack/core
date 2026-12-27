/**
 * Stack — API Adapter
 * -------------------------------------------------------
 * Implements StackAdapter over HTTP. On open(), calls the
 * discovery endpoint to populate StackCapabilities before
 * returning, so capabilities are available synchronously
 * once the adapter is in hand.
 *
 * Authentication uses a bearer token in the Authorization header. A token
 * is either handed in (`token`) or earned by proving key possession
 * against a DID (`credential`) — see docs/spec/wire-format.md
 * § Authentication.
 *
 * Every call is a request: nothing is queued while the server is
 * unreachable. Opt-in optimistic concurrency (ifVersion → If-Match) is
 * supported on every write: each method maps to one request, and the
 * precondition rides on it as `If-Match`.
 *
 * The write options that describe storage rather than the request are
 * omitted from the methods below rather than dropped inside them, so the
 * signature says what travels: the server writes its own version snapshot
 * and its own journal entry from the change it applies, and decides its
 * own version bump the same way. See docs/spec/versioning.md § Storage per
 * adapter.
 */

import { DelegationRefusedError, StackError } from '@haverstack/core';
import type {
  GovernanceLogPage,
  GovernanceLogQuery,
  JournalQuery,
  VersionsQuery,
  RecordJournalEntry,
  StackRecord,
  PutAttachmentOptions,
  StackType,
  TypeId,
  RecordVersion,
  QueryResult,
  IfVersionOptions,
  AssociationEdit,
  RecordId,
  FileId,
  EntityId,
  RecordChange,
  AuthorityAssociation,
  DataAssociation,
  StackCapabilities,
  AppManifest,
  InstallContent,
  InstallRequestResult,
  SubscribeOptions,
  DeepReadonly,
} from '@haverstack/core';
import { OwnerMismatchError, filtersContent } from '@haverstack/core/adapter';
import type { AdapterQuery, BlobInfo, BlobsQuery, StackAdapter } from '@haverstack/core/adapter';
import { base64urlEncode, contentDispositionFilename } from '@haverstack/core/wire';
import type { DidCredential } from '@haverstack/core/wire';
import {
  isWireError,
  deserializeError,
  errorForStatus,
  isWireAuthError,
  isProtocolCompatible,
  isValidCursor,
  supportsChangeFeed,
  supportsInstallRequests,
  supportsBlobListing,
  supportsHead,
  WIRE_ERROR_STATUS,
  supportsDidChallenge,
  supportsDelegation,
  DELEGATION_FORMAT_UCAN,
  CHANGE_FRAME_READY,
  CHANGE_FRAME_RECORD,
  CHANGE_FRAME_RESET,
  WIRE_PROTOCOL_VERSION,
  normalizeCapabilities,
} from '@haverstack/wire-types';
import type {
  WireRecord,
  WireRosterResponse,
  WireSucceedResponse,
  WireQueryResponse,
  WireType,
  WireVersion,
  WireRecordChange,
  WireJournalResponse,
  WireGovernanceLogResponse,
  WireBlobsResponse,
  WireHeadResponse,
  WireVersionsResponse,
  WireReadyFrame,
  DiscoveryChanges,
  DiscoveryResponse,
  WireInstallResponse,
} from '@haverstack/wire-types';
import {
  APIAdapterError,
  APIAdapterAuthError,
  APIAdapterVersionError,
  APIAdapterHandshakeError,
  APIAdapterReauthError,
  APIAdapterInsecureUrlError,
  APIAdapterAuthUnsupportedError,
} from './errors.js';
import { performHandshake } from './handshake.js';
import { withParams, buildQueryParams, buildChangeParams } from './params.js';
import {
  parseRecord,
  parseType,
  parseVersion,
  parseJournalEntry,
  parseGovernanceLogEntry,
  parseChange,
  parseBlobInfo,
} from './parse.js';
import { SseDecoder } from './sse.js';
import type { SseFrame } from './sse.js';
import {
  isLoopbackUrl,
  serverUrlScheme,
  pathSegment,
  fetchOrThrow,
  authHeaders,
  readJsonBody,
  parseJsonBody,
  requireRecordBody,
  requireBody,
  unusableCursorError,
  successBody,
  requireNullableBody,
} from './transport.js';

// -------------------------------------------------------
// Public option types
// -------------------------------------------------------

export type APIAdapterOpenOptions = {
  /** Base URL of the stack server e.g. "https://example.com". Trailing slash is stripped. */
  url: string;
  /** Bearer token issued by the stack server. Omit for unauthenticated access. */
  token?: string;
  /**
   * The DID this client expects to own the stack at `url`. Asserted, never
   * used to create: open() throws OwnerMismatchError when discovery reports
   * anything else, the new DID included once the owner's identity has been
   * succeeded. Omit when the URL is the only expectation you have.
   * See docs/spec/identity.md § Succeeding the owner.
   */
  ownerEntityId?: EntityId;
  /**
   * A DID and a signing callback — never a private key. open() performs the
   * challenge–response handshake with it and re-runs that handshake when a
   * token expires, so callers never handle token lifecycle themselves.
   * Mutually exclusive with `token`.
   */
  credential?: DidCredential;
  /**
   * Permit a plaintext `http://` URL to a host that isn't loopback. Off by
   * default: everything this adapter carries — a bearer token, a signed
   * handshake, and the stack's contents — is readable and rewritable by
   * anything on the path. Loopback needs no flag, so local development and
   * a sidecar server are unaffected.
   */
  allowInsecure?: boolean;
};

/**
 * `bytes` is sent as-is under the Content-Type in `headers`, in place of a
 * JSON body. The caller names it because a typed array from another realm
 * is not `instanceof Uint8Array`, so the body's type cannot tell.
 * `presentsChain` marks a body whose delegation chain the server may refuse
 * apart from the session: see refusedChain().
 */
type RequestOptions = {
  nullOn404?: boolean;
  ifMatch?: number;
  bytes?: Uint8Array;
  headers?: Record<string, string>;
  presentsChain?: boolean;
};

// -------------------------------------------------------
// Change feed reconnection
// -------------------------------------------------------

/** Reconnect delay: exponential to a ceiling, then jittered across the whole range. */
const RECONNECT_BASE_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;

/**
 * Full jitter rather than a fixed backoff: a server restart drops every
 * client at once, and an undithered schedule brings them all back
 * together — repeatedly, since the stampede that fails reconnects in
 * lockstep too.
 */
const reconnectDelay = (attempt: number): number => {
  const ceiling = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** attempt);
  return Math.random() * ceiling;
};

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Whether a feed error is one reconnecting cannot recover. A 4xx faults the
 * request, and the reconnect sends the same one, so retrying only spins. A
 * 5xx is the server's own trouble and may clear — a shed-load `timeout`
 * reconnects.
 */
const isFatalFeedError = (err: unknown): boolean => {
  if (err instanceof APIAdapterAuthError) return true;
  if (err instanceof StackError) {
    const status = WIRE_ERROR_STATUS[err.code];
    return status >= 400 && status < 500;
  }
  return false;
};

// -------------------------------------------------------
// APIAdapter
// -------------------------------------------------------

/** One paged list endpoint, and the window of it to read. */
type PagedRead<C extends number | string, W extends { cursor: C | null }, R, T> = {
  cursorParam: string;
  cursor: C | undefined;
  /** Whether a body's cursor is one this endpoint names. */
  isCursor: (cursor: unknown) => cursor is C;
  limit: number | undefined;
  items: (body: W) => R[];
  parse: (raw: R) => T;
  /** Whether `next` lands somewhere the read from `prev` has not been. */
  advances: (next: C, prev: C) => boolean;
};

export class APIAdapter implements StackAdapter {
  readonly capabilities: StackCapabilities;
  /** The owner discovery reported, or the one a succeed() here has since moved it to. */
  private owner: string;

  /** Members and apps write a hosted store too. */
  readonly writers = 'shared';

  /**
   * `GET /changes`, present only when discovery advertises a feed. Without
   * one, Stack refuses subscribe() rather than serve this client's own
   * writes as the whole. See docs/spec/change-feed.md.
   */
  readonly subscribeChanges?: (
    opts: DeepReadonly<SubscribeOptions>,
    handler: (change: RecordChange) => void,
  ) => Promise<() => void>;

  /**
   * Present this app's manifest for the owner to approve, as the key this
   * adapter authenticated with. `pending` until the owner approves this
   * manifest for this key; `installed`, with the `_install` record, once
   * applying it would change nothing. Present only when discovery
   * advertises install requests. See docs/spec/wire-format.md § Installs.
   */
  readonly requestInstall?: (manifest: DeepReadonly<AppManifest>) => Promise<InstallRequestResult>;

  /**
   * `GET /blobs`, present only when discovery advertises it: an optional
   * method's presence is the capability, so a copy or a collection tells
   * from it alone whether this store can be enumerated.
   * See docs/spec/wire-format.md § Blobs.
   */
  readonly listBlobs?: (query?: DeepReadonly<BlobsQuery>) => Promise<BlobInfo[]>;

  /**
   * `GET /head`, present only when discovery advertises it, on the same
   * terms as listBlobs(). See docs/spec/wire-format.md § Head.
   */
  readonly head?: () => Promise<string>;

  /** Shared by every request that finds its token expired at the same moment. */
  private reauthInFlight: Promise<string> | null = null;

  private constructor(
    private readonly baseUrl: string,
    private token: string | undefined,
    private readonly credential: DidCredential | undefined,
    ownerEntityId: string,
    capabilities: StackCapabilities,
    /** The feed discovery advertised, if any. Absent means the server offers none. */
    private readonly changeFeed: DiscoveryChanges | undefined,
    /** Whether discovery advertised `POST /installs`. */
    installRequests: boolean,
    /** Whether discovery advertised `GET /blobs`. */
    blobListing: boolean,
    /** Whether discovery advertised `GET /head`. */
    reportsHead: boolean,
  ) {
    this.capabilities = capabilities;
    this.owner = ownerEntityId;
    if (blobListing) {
      this.listBlobs = (query = {}) =>
        this.readList('/blobs', {
          cursorParam: 'afterFileId',
          cursor: query.afterFileId,
          isCursor: isString,
          limit: query.limit,
          items: (body: WireBlobsResponse) => body.blobs,
          parse: parseBlobInfo,
          advances: (next, prev) => next > prev,
        });
    }
    if (changeFeed) this.subscribeChanges = (opts, handler) => this.relayFeed(opts, handler);
    if (installRequests) this.requestInstall = (manifest) => this.postInstall(manifest);
    if (reportsHead) {
      this.head = async () => (await this.requestBody<WireHeadResponse>('GET', '/head')).head;
    }
  }

  get ownerEntityId(): string {
    return this.owner;
  }

  /**
   * Connect to a remote stack server, reading its discovery document before
   * returning. Throws APIAdapterAuthError on 401, APIAdapterConnectionError
   * when the server is unreachable, and OwnerMismatchError when
   * `ownerEntityId` disagrees with the owner discovery reports.
   */
  static async open(opts: APIAdapterOpenOptions): Promise<APIAdapter> {
    const baseUrl = opts.url.replace(/\/$/, '');
    // Before the credential is spent and before anything is sent, for the
    // same reason the owner check comes early: a signature made over a
    // plaintext connection is already compromised by the time it fails.
    const scheme = serverUrlScheme(baseUrl);
    if (scheme === null) {
      throw new APIAdapterError(`Not an http(s) URL: "${baseUrl}"`);
    }
    if (scheme === 'http' && !opts.allowInsecure && !isLoopbackUrl(baseUrl)) {
      throw new APIAdapterInsecureUrlError(baseUrl);
    }
    // Refused rather than resolved by precedence: one of the two would be
    // silently ignored, and which one is not obvious from either name.
    if (opts.token !== undefined && opts.credential !== undefined) {
      throw new APIAdapterError(
        'Pass either `token` or `credential`, not both: a static token and a DID credential ' +
          'are two ways to obtain the same session.',
      );
    }
    const res = await fetchOrThrow(baseUrl, `${baseUrl}/.well-known/stack`, {
      headers: authHeaders(opts.token),
    });

    if (res.status === 401) throw new APIAdapterAuthError();
    if (!res.ok) {
      throw new APIAdapterError(`Discovery failed: server returned ${res.status}`, res.status);
    }

    const discovery = await successBody<DiscoveryResponse>(res, 'GET', '/.well-known/stack');

    if (!isProtocolCompatible(discovery.version ?? '')) {
      throw new APIAdapterVersionError(
        discovery.version,
        discovery.version
          ? `Server at "${baseUrl}" speaks wire protocol "${discovery.version}"; this client ` +
              `speaks "${WIRE_PROTOCOL_VERSION}".`
          : `Server at "${baseUrl}" reported no wire protocol version in discovery; ` +
              `"${WIRE_PROTOCOL_VERSION}" is required.`,
      );
    }

    // After version negotiation: a differing major means fields may not mean
    // what this client reads them as, so `ownerEntityId` isn't worth comparing yet.
    if (opts.ownerEntityId !== undefined && discovery.ownerEntityId !== opts.ownerEntityId) {
      throw new OwnerMismatchError(
        opts.ownerEntityId,
        discovery.ownerEntityId,
        `the server at "${baseUrl}"`,
      );
    }

    // Last, so a credential is never spent on a server this client has
    // already decided to refuse — a signature is the one thing here that
    // keeps its value after the connection is abandoned.
    let token = opts.token;
    if (opts.credential) {
      if (!supportsDidChallenge(discovery)) {
        throw new APIAdapterAuthUnsupportedError(
          `Server at "${baseUrl}" does not advertise the "did-challenge" auth method; a DID ` +
            'credential has no handshake to perform against it.',
        );
      }
      // The one format this client sends; its envelopes name it in their tag.
      if (
        opts.credential.delegationChain &&
        !supportsDelegation(discovery, DELEGATION_FORMAT_UCAN)
      ) {
        throw new APIAdapterAuthUnsupportedError(
          `Server at "${baseUrl}" does not accept "${DELEGATION_FORMAT_UCAN}" delegations; a ` +
            'credential carrying one cannot act for its subject there.',
        );
      }
      token = (await performHandshake(baseUrl, opts.credential)).token;
    }

    return new APIAdapter(
      baseUrl,
      token,
      opts.credential,
      discovery.ownerEntityId,
      // One rule for every entry, applied once: absent, malformed or
      // unrecognized reads as the least capable value it could stand for.
      normalizeCapabilities(discovery.capabilities),
      // Kept whole rather than reduced to a flag: `resume` and `records`
      // are what subscribeChanges() promises its caller, and a client that
      // forgot them would assume both.
      supportsChangeFeed(discovery) ? discovery.changes : undefined,
      supportsInstallRequests(discovery),
      supportsBlobListing(discovery),
      supportsHead(discovery),
    );
  }

  // -------------------------------------------------------
  // Request helpers
  // -------------------------------------------------------

  /**
   * Build the typed error for a failed response: `code` in the wire error
   * body is authoritative, falling back to status-based reconstruction,
   * then to a generic APIAdapterError. See docs/spec/wire-format.md
   * § Error responses.
   */
  private async errorForResponse(res: Response, method: string, path: string): Promise<Error> {
    const body = await readJsonBody(res);
    if (isWireError(body)) return deserializeError(body);
    const message = `HTTP ${res.status}: ${method} ${path}`;
    return errorForStatus(res.status, message) ?? new APIAdapterError(message, res.status);
  }

  /**
   * Renew the session, coalescing callers that found the same token stale.
   * A request whose token has already been replaced takes the new one
   * rather than spending a second handshake to arrive at it.
   */
  private async reauthenticate(staleToken: string | undefined): Promise<string> {
    if (this.token !== undefined && this.token !== staleToken) return this.token;
    this.reauthInFlight ??= performHandshake(this.baseUrl, this.credential!)
      .then((session) => {
        this.token = session.token;
        return session.token;
      })
      .finally(() => {
        this.reauthInFlight = null;
      });
    return this.reauthInFlight;
  }

  /**
   * Send a request, and on 401 renew the session once and repeat it. The
   * headers are rebuilt per attempt so the retry carries the new token.
   * Without a credential there is nothing to renew and the 401 stands. A
   * refused chain is not a refused session, so it is thrown, never renewed.
   */
  private async send(
    url: string,
    build: (token: string | undefined) => RequestInit,
    presentsChain = false,
  ): Promise<Response> {
    const attempt = async (token: string | undefined): Promise<Response> => {
      const res = await fetchOrThrow(this.baseUrl, url, build(token));
      const refusal = presentsChain && res.status === 401 ? await refusedChain(res) : null;
      if (refusal) throw refusal;
      return res;
    };

    const stale = this.token;
    let res = await attempt(stale);
    if (res.status !== 401) return res;
    if (!this.credential) throw new APIAdapterAuthError();

    let renewed: string;
    try {
      renewed = await this.reauthenticate(stale);
    } catch (err) {
      // Only a refused credential is a failed renewal. A dropped connection
      // or a server in trouble surfaces as itself, so a caller can tell it
      // may clear — the change feed reconnects through one.
      if (!(err instanceof APIAdapterHandshakeError)) throw err;
      throw new APIAdapterReauthError(
        `Session at "${this.baseUrl}" expired and re-authenticating failed.`,
        err,
      );
    }

    res = await attempt(renewed);
    // One retry, never a loop: a token minted seconds ago and refused is a
    // credential that no longer authorizes this request, not a stale session.
    if (res.status === 401) {
      throw new APIAdapterReauthError(
        `Re-authenticated against "${this.baseUrl}" and the retried request was still refused.`,
      );
    }
    return res;
  }

  /**
   * `null` only for a 404 the caller opted into reading as absence;
   * `undefined` for a response with no body. Which of those an endpoint
   * may answer is for the typed helpers below to judge.
   */
  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    { nullOn404 = false, ifMatch, bytes, headers: extra, presentsChain }: RequestOptions = {},
  ): Promise<T | null | undefined> {
    const build = (token: string | undefined): RequestInit => {
      const headers = authHeaders(token, extra);
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      // Opt-in optimistic-concurrency precondition (see Stack's ifVersion).
      // A mismatch gets a 412 with a version_conflict wire body, which
      // errorForResponse() below reconstructs as StackVersionConflictError.
      if (ifMatch !== undefined) headers['If-Match'] = `"${ifMatch}"`;
      const encoded = bytes ?? (body !== undefined ? JSON.stringify(body) : undefined);
      return { method, headers, body: encoded as BodyInit | undefined };
    };
    const res = await this.send(`${this.baseUrl}${path}`, build, presentsChain);

    if (res.status === 404 && nullOn404) return null;
    if (!res.ok) throw await this.errorForResponse(res, method, path);
    if (res.status === 204) return undefined;

    return (await parseJsonBody(res, method, path)) as T | null | undefined;
  }

  /** A mutation that bumps `version`, owed the record it produced. */
  private async requestRecord(
    method: string,
    path: string,
    body?: unknown,
    opts: Omit<RequestOptions, 'nullOn404'> = {},
  ): Promise<StackRecord> {
    const raw = await this.request<WireRecord>(method, path, body, opts);
    return requireRecordBody(raw, `${method} ${path}`);
  }

  /** A read with no "absent" case, owed its body. */
  private async requestBody<T>(method: string, path: string, body?: unknown): Promise<T> {
    return requireBody(await this.request<T>(method, path, body), `${method} ${path}`);
  }

  /** A read that answers "not there" with a 404, returned as null. */
  private async requestNullable<T>(path: string): Promise<T | null> {
    const raw = await this.request<T>('GET', path, undefined, { nullOn404: true });
    return requireNullableBody(raw, `GET ${path}`);
  }

  private async requestBinary(path: string): Promise<Uint8Array> {
    const res = await this.send(`${this.baseUrl}${path}`, (token) => ({
      headers: authHeaders(token),
    }));

    if (!res.ok) throw await this.errorForResponse(res, 'GET', path);
    return new Uint8Array(await res.arrayBuffer());
  }

  // -------------------------------------------------------
  // Records
  // -------------------------------------------------------

  async createRecord(record: DeepReadonly<StackRecord>): Promise<StackRecord> {
    return this.requestRecord('POST', '/records', record);
  }

  // Always opts into tombstones: hiding them is Stack.get()'s policy, and
  // the verbs that refuse or undelete one have to be able to find it.
  async getRecord(id: RecordId): Promise<StackRecord | null> {
    const raw = await this.requestNullable<WireRecord>(
      `/records/${pathSegment(id)}?includeDeleted=true`,
    );
    return raw ? parseRecord(raw) : null;
  }

  /**
   * `GET /roster`: null when the stack designates no roster or this session
   * cannot read it. See docs/spec/wire-format.md § Roster.
   */
  async getStackRoster(): Promise<StackRecord | null> {
    const raw = await this.requestNullable<WireRosterResponse>('/roster');
    return raw ? parseRecord(raw) : null;
  }

  /**
   * `POST /identity/succeed`: present `[commitment, succession, ...]`,
   * encoded, as the identity it names, and get the succession the server
   * holds. Safe to retry. Rejects with DelegationRefusedError when the chain
   * is refused, and StackConflictError when the stack's records contradict
   * it. See docs/spec/wire-format.md § Succession.
   */
  async succeed(chain: DeepReadonly<Uint8Array[]>): Promise<{ from: EntityId; to: EntityId }> {
    const path = '/identity/succeed';
    const body = { delegationChain: chain.map(base64urlEncode) };
    const raw = await this.request<WireSucceedResponse>('POST', path, body, {
      presentsChain: true,
    });
    const { from, to } = requireBody(raw, `POST ${path}`);
    if (from === this.owner) this.owner = to;
    return { from, to };
  }

  /**
   * The bare patch travels — no record fields ride along. The server merges
   * it into its own current state and assigns the new version; the response
   * is authoritative.
   */
  async patchContent(
    id: RecordId,
    patch: DeepReadonly<Record<string, unknown | null>>,
    opts: DeepReadonly<IfVersionOptions> = {},
  ): Promise<StackRecord> {
    return this.writeAspect('PATCH', id, 'content', patch, opts);
  }

  /** One aspect write: a request to `/records/:id/<aspect>`, fenced by `If-Match`. */
  private writeAspect(
    method: 'PATCH' | 'PUT' | 'POST',
    id: RecordId,
    aspect: 'content' | 'parent' | 'unlisted' | 'associations' | 'permissions',
    body: unknown,
    opts: IfVersionOptions,
  ): Promise<StackRecord> {
    return this.requestRecord(method, `/records/${pathSegment(id)}/${aspect}`, body, {
      ifMatch: opts.ifVersion,
    });
  }

  async setParent(
    id: RecordId,
    parentId: RecordId | null,
    opts: DeepReadonly<IfVersionOptions> = {},
  ): Promise<StackRecord> {
    return this.writeAspect('PUT', id, 'parent', { parentId }, opts);
  }

  async setUnlisted(
    id: RecordId,
    unlisted: boolean,
    opts: DeepReadonly<IfVersionOptions> = {},
  ): Promise<StackRecord> {
    return this.writeAspect('PUT', id, 'unlisted', { unlisted }, opts);
  }

  /** `POST /installs`, behind requestInstall(). */
  private async postInstall(manifest: DeepReadonly<AppManifest>): Promise<InstallRequestResult> {
    const raw = await this.request<WireInstallResponse>('POST', '/installs', { manifest });
    if (raw?.status === 'pending') return { status: 'pending' };
    if (raw?.status === 'installed' && raw.install) {
      return {
        status: 'installed',
        install: parseRecord(raw.install) as StackRecord & { content: InstallContent },
      };
    }
    throw new APIAdapterError(
      'POST /installs answered with neither a pending nor an installed body',
    );
  }

  async commitMigration(
    id: RecordId,
    toTypeId: TypeId,
    content: DeepReadonly<Record<string, unknown>>,
    opts: DeepReadonly<{ ifVersion?: number }> = {},
  ): Promise<StackRecord> {
    return this.requestRecord(
      'POST',
      `/records/${pathSegment(id)}/migrate`,
      { toTypeId, content },
      { ifMatch: opts.ifVersion },
    );
  }

  /**
   * A soft delete answers with the record it produced; a purge bumps
   * no version and answers with the record it destroyed, which is where
   * the files the purge stranded are read from. Null is reserved for a
   * purge that found nothing, the same shape a local adapter reports.
   * See docs/spec/wire-format.md § Records.
   */
  async deleteRecord(
    id: RecordId,
    opts: DeepReadonly<{ purge?: boolean; ifVersion?: number }> = {},
  ): Promise<StackRecord | null> {
    const path = opts.purge
      ? `/records/${pathSegment(id)}?purge=true`
      : `/records/${pathSegment(id)}`;
    const raw = await this.request<WireRecord>('DELETE', path, undefined, {
      ifMatch: opts.ifVersion,
      // An unconditional purge of a record that isn't there purged
      // nothing, which is not an error — the same answer the local
      // adapters give by returning null. A CAS is a real precondition, so
      // its 404 is left to throw.
      ...(opts.purge && opts.ifVersion === undefined && { nullOn404: true }),
    });
    return raw === null ? null : requireRecordBody(raw, `DELETE ${path}`);
  }

  async undeleteRecord(
    id: RecordId,
    opts: DeepReadonly<{ ifVersion?: number }> = {},
  ): Promise<StackRecord> {
    return this.requestRecord('POST', `/records/${pathSegment(id)}/undelete`, undefined, {
      ifMatch: opts.ifVersion,
    });
  }

  /**
   * `Stack` has already resolved and checked the query, against this
   * adapter's own capabilities, so it travels as given. See
   * docs/spec/adapters.md § Interface split.
   */
  async queryRecords(query: DeepReadonly<AdapterQuery>): Promise<QueryResult> {
    let body: WireQueryResponse;
    if (filtersContent(this.capabilities)) {
      // POST /records/query supports the full query shape including content field filters
      body = await this.requestBody<WireQueryResponse>('POST', '/records/query', query);
    } else {
      // A server reaching no content only exposes GET /records
      body = await this.requestBody<WireQueryResponse>(
        'GET',
        withParams('/records', buildQueryParams(query)),
      );
    }

    return {
      records: body.records.map(parseRecord),
      cursor: body.cursor,
    };
  }

  // -------------------------------------------------------
  // Associations and permissions
  // -------------------------------------------------------
  //
  // `expectSet` is not sent: the server's own Stack reads the set its rules
  // check and compares it inside the request.

  async editAssociations(
    id: RecordId,
    edits: DeepReadonly<AssociationEdit[]>,
    opts: DeepReadonly<IfVersionOptions> = {},
  ): Promise<StackRecord> {
    return this.writeAspect('POST', id, 'associations', { changes: edits }, opts);
  }

  async setAssociations(
    id: RecordId,
    associations: DeepReadonly<DataAssociation[]>,
    opts: DeepReadonly<IfVersionOptions> = {},
  ): Promise<StackRecord> {
    return this.writeAspect('PUT', id, 'associations', { associations }, opts);
  }

  async editAccess(
    id: RecordId,
    edits: DeepReadonly<AssociationEdit[]>,
    opts: DeepReadonly<IfVersionOptions> = {},
  ): Promise<StackRecord> {
    return this.writeAspect('POST', id, 'permissions', { changes: edits }, opts);
  }

  async setAccess(
    id: RecordId,
    permissions: DeepReadonly<AuthorityAssociation[]>,
    opts: DeepReadonly<IfVersionOptions> = {},
  ): Promise<StackRecord> {
    return this.writeAspect('PUT', id, 'permissions', { permissions }, opts);
  }

  // -------------------------------------------------------
  // Versions
  // -------------------------------------------------------

  /**
   * Reads the window the caller asked for, across as many requests as the
   * server's own page cap takes. A server may answer a page shorter than
   * the `limit` asked for, and a caller reconstructing a full history would
   * silently get a prefix if this returned the first page. `cursor` is the
   * only end-of-log signal, exactly as it is on a query: null ends the read,
   * and any other has to move it on, or the server is reported rather than a
   * prefix passed off as the whole. The one returned is where the last page
   * read left off. See docs/spec/wire-format.md § Success responses.
   */
  private async readPages<C extends number | string, W extends { cursor: C | null }, R, T>(
    path: string,
    opts: PagedRead<C, W, R, T>,
  ): Promise<{ items: T[]; cursor: C | null }> {
    const { cursorParam, isCursor, limit, items, parse, advances } = opts;
    const out: T[] = [];
    let cursor = opts.cursor;
    for (;;) {
      const params = new URLSearchParams();
      if (cursor !== undefined) params.set(cursorParam, String(cursor));
      // Asks only for what is still outstanding, so a server honoring the
      // limit exactly answers a bounded read in one request.
      if (limit !== undefined) params.set('limit', String(limit - out.length));
      const body = await this.requestBody<W>('GET', withParams(path, params));
      // Appended one at a time rather than spread: a spread is an argument
      // list, and a page may arrive without a ceiling.
      for (const raw of items(body)) out.push(parse(raw));
      if (body.cursor === null) return { items: out, cursor: null };
      if (!isCursor(body.cursor) || (cursor !== undefined && !advances(body.cursor, cursor))) {
        throw unusableCursorError(`GET ${path}`, body.cursor);
      }
      cursor = body.cursor;
      if (limit !== undefined && out.length >= limit) return { items: out, cursor };
    }
  }

  /** readPages() for a read whose caller is handed the items alone. */
  private async readList<C extends number | string, W extends { cursor: C | null }, R, T>(
    path: string,
    opts: PagedRead<C, W, R, T>,
  ): Promise<T[]> {
    const { items } = await this.readPages(path, opts);
    // `limit` is this method's own ceiling, not a request the server is
    // trusted to have honored: a page longer than the one asked for would
    // otherwise hand the caller more than the contract allows.
    return items.slice(0, opts.limit);
  }

  /** See docs/spec/wire-format.md § Versions. */
  async getVersions(
    id: RecordId,
    query: DeepReadonly<VersionsQuery> = {},
  ): Promise<RecordVersion[]> {
    return this.readList(`/records/${pathSegment(id)}/versions`, {
      cursorParam: 'beforeVersion',
      cursor: query.beforeVersion,
      isCursor: isNumber,
      limit: query.limit,
      items: (body: WireVersionsResponse) => body.versions,
      parse: parseVersion,
      // Newest first, so the cursor has to move strictly older.
      advances: (next, prev) => next < prev,
    });
  }

  /**
   * Unbounded when `limit` is omitted — the one read with no ceiling,
   * which is why a server needs the freedom to answer it in pages.
   * See docs/spec/wire-format.md § Journal.
   */
  async getJournal(
    id: RecordId,
    query: DeepReadonly<JournalQuery> = {},
  ): Promise<RecordJournalEntry[]> {
    return this.readList(`/records/${pathSegment(id)}/journal`, {
      cursorParam: 'afterSeq',
      cursor: query.afterSeq,
      isCursor: isNumber,
      limit: query.limit,
      items: (body: WireJournalResponse) => body.entries,
      parse: parseJournalEntry,
      advances: (next, prev) => next > prev,
    });
  }

  /**
   * `GET /governance`, read to the end or to `limit`. A page past the limit
   * is returned whole: its cursor follows its last entry, so cutting it
   * would drop entries the next page never repeats.
   * See docs/spec/wire-format.md § Governance log.
   */
  async getGovernanceLog(query: DeepReadonly<GovernanceLogQuery> = {}): Promise<GovernanceLogPage> {
    const { items, cursor } = await this.readPages('/governance', {
      cursorParam: 'after',
      cursor: query.after,
      isCursor: isString,
      limit: query.limit,
      items: (body: WireGovernanceLogResponse) => body.entries,
      parse: parseGovernanceLogEntry,
      // Opaque, so all that can be told is that it moved.
      advances: (next, prev) => next !== prev,
    });
    return { entries: items, cursor };
  }

  async getVersion(id: RecordId, version: number): Promise<RecordVersion | null> {
    const raw = await this.requestNullable<WireVersion>(
      `/records/${pathSegment(id)}/versions/${pathSegment(version)}`,
    );
    return raw ? parseVersion(raw) : null;
  }

  /**
   * Never restores `associations` — no snapshot carries them, so there is
   * nothing the server could restore associations *from*. See
   * docs/spec/versioning.md § Restore semantics.
   */
  async restoreVersion(
    id: RecordId,
    version: number,
    opts: DeepReadonly<{ ifVersion?: number }> = {},
  ): Promise<StackRecord> {
    return this.requestRecord(
      'POST',
      `/records/${pathSegment(id)}/restore/${pathSegment(version)}`,
      undefined,
      { ifMatch: opts.ifVersion },
    );
  }

  // -------------------------------------------------------
  // Types
  // -------------------------------------------------------

  async saveType(type: DeepReadonly<StackType>): Promise<void> {
    await this.request<void>('POST', '/types', type);
  }

  async getType(id: TypeId): Promise<StackType | null> {
    const raw = await this.requestNullable<WireType>(`/types/${pathSegment(id)}`);
    return raw ? parseType(raw) : null;
  }

  async listTypes(): Promise<StackType[]> {
    return (await this.requestBody<WireType[]>('GET', '/types')).map(parseType);
  }

  // -------------------------------------------------------
  // Attachments
  // -------------------------------------------------------

  /**
   * Unsupported over the wire — always throws. There is no bytes-only
   * upload endpoint to map to, and implementing one anyway would silently
   * mint a record with a default mimeType. Stack.putAttachment() never
   * reaches this on this adapter; the throw guards direct adapter-level
   * callers. See docs/spec/wire-format.md § Upload.
   */
  async putBlob(_data: Uint8Array): Promise<FileId> {
    throw new APIAdapterError(
      'Bytes-only upload is not supported over the wire: POST /attachments always creates ' +
        'an _attachment@1 record. Use Stack.putAttachment(data, { mimeType, filename? }).',
    );
  }

  /**
   * StackAdapter's optional atomic-upload capability: bytes + _attachment@1
   * record in one POST /attachments request. The one adapter that can
   * offer it — bytes and records live behind the same boundary (the
   * server). A security boundary, not an efficiency shortcut; see
   * docs/spec/wire-format.md § Upload.
   */
  async putAttachmentWithMetadata(
    data: Uint8Array,
    opts: DeepReadonly<PutAttachmentOptions>,
  ): Promise<StackRecord> {
    const { mimeType, filename, appId } = opts;
    const params = new URLSearchParams();
    if (appId) params.set('appId', appId);
    const headers: Record<string, string> = { 'Content-Type': mimeType };
    if (filename) {
      headers['Content-Disposition'] = `attachment; ${contentDispositionFilename(filename)}`;
    }
    return this.requestRecord('POST', withParams('/attachments', params), undefined, {
      bytes: data,
      headers,
    });
  }

  async getBlob(fileId: FileId): Promise<Uint8Array> {
    return this.requestBinary(`/attachments/${pathSegment(fileId)}`);
  }

  async deleteBlob(fileId: FileId): Promise<void> {
    await this.request<void>('DELETE', `/attachments/${pathSegment(fileId)}`);
  }

  // -------------------------------------------------------
  // Change feed
  // -------------------------------------------------------

  /**
   * Relay the server's change feed. Resolves on the server's `ready` frame,
   * so subscribe-then-query is gap-free. Reconnecting is invisible to the
   * subscriber while the cursor closes the gap; `onReset` reports a gap it
   * could not close, which reconciling by query repairs.
   * See docs/spec/change-feed.md.
   */
  private async relayFeed(
    opts: DeepReadonly<SubscribeOptions>,
    handler: (change: RecordChange) => void,
  ): Promise<() => void> {
    // A resume cursor becomes a Last-Event-ID header, so it must stay
    // inside the framable charset for the same reason a frame's own id
    // does: an out-of-charset value would span the header line. Refused
    // locally rather than handed to fetch, which rejects it opaquely.
    if (opts.since !== undefined && !isValidCursor(opts.since)) {
      throw new APIAdapterError(
        `Resume cursor "${opts.since}" is not framable (unreserved base64url characters only).`,
      );
    }

    const controller = new AbortController();
    const url = `${this.baseUrl}${withParams('/changes', buildChangeParams(opts))}`;

    let stopped = false;
    let settled = false;
    let cursor = opts.since;

    let onLive: () => void;
    let onFailed: (err: unknown) => void;
    const live = new Promise<void>((resolve, reject) => {
      onLive = resolve;
      onFailed = reject;
    });

    const dispatch = (frame: SseFrame, head: string | undefined): void => {
      // A frame id is a stream position whatever the frame says, so an
      // unrecognized name still advances the cursor. One outside the
      // framable charset is discarded rather than echoed into a header.
      if (frame.id !== undefined && isValidCursor(frame.id)) cursor = frame.id;

      switch (frame.event) {
        case CHANGE_FRAME_READY:
          if (!settled) {
            settled = true;
            onLive();
          }
          return;
        case CHANGE_FRAME_RECORD: {
          // A single unparseable record frame is a server defect, not a
          // dead connection: report it and read on, rather than tearing the
          // stream down and reconnecting into the same frame.
          let change: RecordChange;
          try {
            change = parseChange(JSON.parse(frame.data) as WireRecordChange);
          } catch (err) {
            opts.onError?.(err);
            return;
          }
          handler(change);
          return;
        }
        case CHANGE_FRAME_RESET:
          // The cursor is worthless now, so the next reconnect starts from
          // this connection's head rather than replaying against a
          // position the server has already refused.
          cursor = head;
          opts.onReset?.();
          return;
        default:
          // A name this client does not know is ignored, never an error:
          // that is what makes a later frame additive rather than a break.
          return;
      }
    };

    const pump = async (): Promise<void> => {
      let attempt = 0;
      while (!stopped) {
        const openedAt = Date.now();
        try {
          await this.readFeed(url, controller, () => cursor, dispatch);
        } catch (err) {
          if (stopped) return;
          // A first connection that never came up is the caller's error to
          // handle, not a reconnect: subscribeChanges() has not resolved.
          if (!settled) {
            settled = true;
            onFailed(err);
            return;
          }
          opts.onError?.(err);
          // A credential that cannot authenticate or is not authorized will
          // fail the reconnect the same way: reconnecting only spins. The
          // caller was told through onError; stop rather than loop until it
          // unsubscribes. A transient drop (network, 5xx, overflow-close)
          // is not fatal and reconnects below.
          if (isFatalFeedError(err)) return;
        }
        if (stopped) return;
        // A connection that stayed up did its job; only a flapping one
        // escalates. Without this, a server accepting and dropping in
        // sequence would be reconnected against as fast as it could refuse.
        if (Date.now() - openedAt >= RECONNECT_BASE_MS) attempt = 0;
        await sleep(reconnectDelay(attempt++));
      }
    };

    void pump();
    await live;

    return () => {
      stopped = true;
      controller.abort();
    };
  }

  /**
   * One connection, read to its end. Returns when the server closes the
   * stream — an ordinary event that the caller answers by reconnecting,
   * not a failure.
   */
  private async readFeed(
    url: string,
    controller: AbortController,
    cursor: () => string | undefined,
    dispatch: (frame: SseFrame, head: string | undefined) => void,
  ): Promise<void> {
    const res = await this.send(url, (token) => {
      const headers = authHeaders(token, { Accept: 'text/event-stream' });
      const since = cursor();
      if (since !== undefined) headers['Last-Event-ID'] = since;
      return { headers, signal: controller.signal };
    });

    if (!res.ok) throw await this.errorForResponse(res, 'GET', '/changes');
    if (!res.body) {
      throw new APIAdapterError(`GET /changes at "${this.baseUrl}" answered with no stream body.`);
    }

    // This connection's own head, as its ready frame reported it — the
    // position a reset falls back to.
    let head: string | undefined;

    const decoder = new SseDecoder();
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        for (const frame of decoder.push(value)) {
          if (frame.event === CHANGE_FRAME_READY && head === undefined) {
            // A malformed ready payload costs the reset fallback its head
            // cursor, not the connection: treat the head as unknown. It is
            // charset-checked like a frame id, since it becomes the
            // Last-Event-ID fetch would refuse on every reconnect.
            try {
              const ready = (JSON.parse(frame.data || '{}') as WireReadyFrame).cursor;
              head = ready !== undefined && isValidCursor(ready) ? ready : undefined;
            } catch {
              head = undefined;
            }
          }
          dispatch(frame, head);
        }
      }
    } finally {
      reader.releaseLock();
    }
  }
}

/** What a 401 says of the chain its request presented, or null when it refuses the session. */
const refusedChain = async (res: Response): Promise<DelegationRefusedError | null> => {
  const body = await readJsonBody(res);
  return isWireAuthError(body) && body.error.code === 'invalid_delegation'
    ? new DelegationRefusedError(body.error.message)
    : null;
};

const isNumber = (value: unknown): value is number => typeof value === 'number';
const isString = (value: unknown): value is string => typeof value === 'string';
