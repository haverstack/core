/**
 * Identifiers, and the Actor that pairs two of them.
 */

import type { DeepReadonly } from './deep-readonly.js';
/**
 * Crockford base-32 encoded ID — time-sortable, unique within a stack.
 * Format: 9-char timestamp prefix + 3-char random suffix = 12 chars total.
 * Human-readable and URL-safe. Uniqueness is within-stack only;
 * cross-stack references must include a stackUrl to disambiguate.
 */
export type RecordId = string;

/** Namespaced, versioned type identifier e.g. "com.example.myapp/note@2" */
export type TypeId = string;

/** A type family: a TypeId without its version, e.g. "com.example.myapp/note" */
export type BaseId = string;

/** Opaque file identifier returned by putBlob() */
export type FileId = string;

/**
 * Reverse-DNS identifier for the software that wrote a Record, e.g.
 * "com.example.myapp" — not a RecordId. Self-reported and never a
 * permission input; `StackRecord.createdBy.principalId` is the verified
 * counterpart.
 * See docs/spec/identity.md § App.
 */
export type AppId = string;

/**
 * Identifies a "who" — a DID string, e.g. "did:key:z6Mk...". A
 * self-certifying identifier that means the same thing in every stack,
 * unlike a RecordId. did:key is the mandatory floor method (see did/did.ts).
 * See docs/spec/identity.md.
 */
export type EntityId = string;

/**
 * Who did something, and through which principal. `subjectId` is who the
 * act is attributed to; `principalId` is who authenticated, present only
 * when it differs — a delegated app acting for its user. `Stack` stores
 * a `principalId` equal to `subjectId` as absent, so the two spellings of
 * "acted as itself" never diverge. See docs/spec/data-model.md § Actor.
 */
export type Actor = {
  subjectId: EntityId;
  principalId?: EntityId;
};

/**
 * What a request can do to a Record: the grant actions without `-own`/`-any`.
 * Each builds its own reach, and a signed delegation authorizes them by name.
 */
export type RecordVerb = 'create' | 'read' | 'update' | 'delete';

/**
 * What a delegation verifier reports of any chain whose signatures and
 * links hold: whom it is about, whom it ends at, when, and the CID and
 * issuer of each link. Whether it holds now — its time bounds, this stack's
 * revocations and successions and, for one acting as the owner, its roster —
 * is core's to decide.
 */
type VerifiedChain = {
  subjectId: EntityId;
  /** The DID the chain's last link names. */
  principalId: EntityId;
  /** The chain's latest start, or null if no link has one. */
  notBefore: Date | null;
  /** The chain's earliest expiry, or null if no link expires. */
  expiresAt: Date | null;
  /**
   * Each link's CID, root first: what a `_revocation` names, so revoking
   * one cuts off the chain through it.
   */
  cids: string[];
  /**
   * The DID that issued each link, root first: a record delegation ends
   * when any of them succeeds. See docs/spec/identity.md § Succession.
   */
  issuers: EntityId[];
};

/**
 * A chain letting its principal act on the subject's behalf: the only kind
 * a session may carry. See docs/spec/access-control.md § Signed delegations.
 */
export type VerifiedRecordDelegation = VerifiedChain & {
  kind: 'record';
  /**
   * The families the chain names for the principal to act on, each as a
   * grant names one. What they convey is core's to read, by the grant
   * rules; a chain conveying nothing is refused there.
   */
  families: BaseId[];
  /** The verbs allowed on every family named. */
  verbs: RecordVerb[];
};

/**
 * A chain naming `principalId` as the identity succeeding `subjectId`. It
 * authorizes no record verb. See docs/spec/identity.md § Successor commitment.
 */
export type VerifiedSuccession = VerifiedChain & { kind: 'succession' };

/** What a verified chain is, by `kind`: every chain is exactly one of these. */
export type VerifiedDelegation = VerifiedRecordDelegation | VerifiedSuccession;

/**
 * Decodes an encoded delegation chain, root first, and checks its
 * signatures and links, throwing to refuse it. Nothing about time or
 * revocation: core decides those against its own clock and Records.
 * `@haverstack/ucan`'s delegationVerifier() is one.
 */
export type DelegationVerifier = (chain: DeepReadonly<Uint8Array[]>) => Promise<VerifiedDelegation>;

/**
 * What asActor() scopes to: an Actor plus the delegation chain, root
 * first, a delegated session rests on. Of the four shapes, Actor is who
 * acted, as Records store it; ActorOptions hands one to a Stack verb;
 * Session adds the chain, which never reaches attribution; TokenSession
 * is a Session with `principalId` always filled.
 */
export type Session = Actor & { delegationChain?: Uint8Array[] };
