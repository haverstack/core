/**
 * @haverstack/core/seal
 * -------------------------------------------------------
 * Sealed content: a Record's content encrypted before it reaches the host,
 * for the few Records a group would rather the host couldn't read. The
 * format is a standard JWE (RFC 7516), so any client holding the key can
 * open it without the app that wrote it. See docs/spec/sealed.md.
 *
 * Sealing happens in the client, on content alone. `Stack`, the adapters and
 * the wire store a sealed Record as they store any other, under a Type whose
 * schema is SEALED_SCHEMA, and never see a key.
 */

import { StackValidationError } from './errors.js';
import { validateRecordId } from './stack/record-id.js';
import {
  dropAbsentFields,
  isPlainObject,
  validateContent,
  validateContentKeys,
  validateReservedKeys,
} from './validate.js';
import { base64urlDecode, base64urlEncode } from './wire/auth.js';
import type { ContentOf } from './type-handle.js';
import type { DeepReadonly, RecordId, TypeId, TypeSchema } from './types/index.js';

// -------------------------------------------------------
// Errors
// -------------------------------------------------------

export type SealedContentErrorCode =
  /** Not sealed content, or sealed some way this format doesn't define. */
  | 'malformed'
  /** Sealed with a key that was not given. */
  | 'unknown-key'
  /** Altered since it was sealed, or not sealed with the key it names. */
  | 'not-authentic'
  /** Sealed for another Record, so whoever stores it has moved it. */
  | 'wrong-record';

/**
 * Why sealed content could not be opened. Outside the StackError hierarchy:
 * opening happens in the client, so there is no wire code or status to
 * carry. See docs/spec/wire-format.md § The taxonomy root.
 */
export class SealedContentError extends Error {
  constructor(
    readonly code: SealedContentErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'SealedContentError';
  }
}

// -------------------------------------------------------
// The key
// -------------------------------------------------------

const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** What binds one encryption: the nonce, and the bytes authenticated beside it. */
export type SealingParams = { iv: Uint8Array; additionalData: Uint8Array };

/**
 * A key as core uses it: its id and two callbacks, never the key, as a
 * `DidCredential` is. An app may back it with an OS keychain, a hardware key
 * or a prompt. Both callbacks are AES-256-GCM with a 128-bit tag at the end
 * of the ciphertext, which is what Web Crypto's AES-GCM returns.
 */
export type SealingKey = {
  /** From `sealingKeyId()`. */
  keyId: string;
  encrypt: (plaintext: Uint8Array, params: SealingParams) => Promise<Uint8Array>;
  /** Null when the ciphertext does not authenticate; throws for anything else. */
  decrypt: (ciphertext: Uint8Array, params: SealingParams) => Promise<Uint8Array | null>;
};

const assertKeyBytes = (bytes: Uint8Array): void => {
  if (bytes.length !== KEY_BYTES) {
    throw new RangeError(`A sealing key is ${KEY_BYTES} bytes, not ${bytes.length}.`);
  }
};

/** A new sealing key, for the caller to keep. */
export const generateSealingKeyBytes = (): Uint8Array =>
  crypto.getRandomValues(new Uint8Array(KEY_BYTES));

/**
 * The key's RFC 7638 thumbprint. It isn't secret, and it is how a key
 * rebuilt from shares is recognized. See docs/spec/recovery.md.
 */
export const sealingKeyId = async (bytes: Uint8Array): Promise<string> => {
  assertKeyBytes(bytes);
  const jwk = utf8(`{"k":"${base64urlEncode(bytes)}","kty":"oct"}`);
  return base64urlEncode(new Uint8Array(await crypto.subtle.digest('SHA-256', jwk)));
};

/**
 * A `SealingKey` for callers holding the key in process. It keeps a
 * non-extractable CryptoKey, so the caller may clear `bytes` afterwards.
 */
export const sealingKeyFromBytes = async (bytes: Uint8Array): Promise<SealingKey> => {
  const keyId = await sealingKeyId(bytes);
  const key = await crypto.subtle.importKey('raw', new Uint8Array(bytes), 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ]);
  const algorithm = ({ iv, additionalData }: SealingParams) => ({
    name: 'AES-GCM',
    iv: new Uint8Array(iv),
    additionalData: new Uint8Array(additionalData),
    tagLength: TAG_BYTES * 8,
  });
  return {
    keyId,
    encrypt: async (plaintext, params) =>
      new Uint8Array(
        await crypto.subtle.encrypt(algorithm(params), key, new Uint8Array(plaintext)),
      ),
    decrypt: async (ciphertext, params) => {
      try {
        return new Uint8Array(
          await crypto.subtle.decrypt(algorithm(params), key, new Uint8Array(ciphertext)),
        );
      } catch (error) {
        // Web Crypto's one answer for a tag that does not match.
        if (error instanceof Error && error.name === 'OperationError') return null;
        throw error;
      }
    },
  };
};

// -------------------------------------------------------
// The sealed Type
// -------------------------------------------------------

/**
 * The schema of every sealed Type. A Type is sealed when this is its whole
 * schema. See docs/spec/sealed.md § A sealed Type.
 */
export const SEALED_SCHEMA = {
  sealed: { kind: 'string', required: true },
} as const satisfies DeepReadonly<TypeSchema>;

/** The content of a sealed Record: one JWE in compact serialization. */
export type SealedContent = ContentOf<typeof SEALED_SCHEMA>;

/** Whether Records of a Type hold sealed content. */
export const isSealedType = ({ schema }: DeepReadonly<{ schema: TypeSchema }>): boolean =>
  Object.keys(schema).length === 1 &&
  schema.sealed?.kind === 'string' &&
  schema.sealed.required === true;

// -------------------------------------------------------
// Seal and open
// -------------------------------------------------------

/** What is encrypted. `recordId` is what stops a host passing one Record's content off as another's. */
type SealedPayload = { recordId: RecordId; typeId: TypeId; content: Record<string, unknown> };

/** Content that was opened, and the Type it was sealed as. */
export type OpenedContent = { typeId: TypeId; content: Record<string, unknown> };

const utf8 = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text);

/**
 * Validate content against the Type it belongs to and seal it for one
 * Record. Validation happens here because the server only ever sees the
 * ciphertext: content that `create()` would refuse for its shape is refused
 * with the same `StackValidationError`. Mint the id with `generateId()` for
 * a new Record. See docs/spec/sealed.md § Validation.
 */
export const sealContent = async <const S extends DeepReadonly<TypeSchema>>(
  key: SealingKey,
  {
    recordId,
    type,
    content: input,
  }: {
    recordId: RecordId;
    type: DeepReadonly<{ id: TypeId }> & { schema: S };
    content: DeepReadonly<ContentOf<S>>;
  },
): Promise<SealedContent> => {
  validateRecordId(recordId);
  const schema = type.schema as TypeSchema;
  const content = dropAbsentFields(input as Record<string, unknown>, schema);
  const errors = [
    ...validateReservedKeys(content),
    ...validateContentKeys(content),
    ...validateContent(content, schema),
  ];
  if (errors.length > 0) throw new StackValidationError(errors);

  const payload: SealedPayload = { recordId, typeId: type.id, content };
  const header = base64urlEncode(
    utf8(JSON.stringify({ alg: 'dir', enc: 'A256GCM', kid: key.keyId })),
  );
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const sealed = await key.encrypt(utf8(JSON.stringify(payload)), {
    iv,
    additionalData: utf8(header),
  });
  const tagAt = sealed.length - TAG_BYTES;
  const parts = [iv, sealed.subarray(0, tagAt), sealed.subarray(tagAt)].map(base64urlEncode);
  // The empty part is JWE's encrypted key, which `dir` has none of.
  return { sealed: [header, '', ...parts].join('.') };
};

const parseJson = (bytes: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(bytes));

type ParsedJwe = { keyId: string; ciphertext: Uint8Array; params: SealingParams };

const parseJwe = (jwe: unknown): ParsedJwe | null => {
  if (typeof jwe !== 'string') return null;
  const [header, encryptedKey, ...rest] = jwe.split('.');
  if (encryptedKey !== '' || rest.length !== 3) return null;
  try {
    const parsed = parseJson(base64urlDecode(header!));
    if (!isPlainObject(parsed)) return null;
    const { alg, enc, kid, ...others } = parsed;
    if (alg !== 'dir' || enc !== 'A256GCM' || typeof kid !== 'string') return null;
    if (Object.keys(others).length > 0) return null;
    const [iv, body, tag] = rest.map(base64urlDecode) as [Uint8Array, Uint8Array, Uint8Array];
    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) return null;
    return {
      keyId: kid,
      ciphertext: Uint8Array.from([...body, ...tag]),
      params: { iv, additionalData: utf8(header!) },
    };
  } catch {
    return null;
  }
};

/** Any key-holder's client may have written the plaintext, so its shape is checked too. */
const parsePayload = (plaintext: Uint8Array): SealedPayload | null => {
  try {
    const parsed = parseJson(plaintext);
    if (!isPlainObject(parsed)) return null;
    const { recordId, typeId, content } = parsed;
    if (typeof recordId !== 'string' || typeof typeId !== 'string') return null;
    return isPlainObject(content) ? { recordId, typeId, content } : null;
  } catch {
    return null;
  }
};

/**
 * Open a Record's sealed content with whichever of `keys` it names. `record`
 * is the Record's id and content, or a version snapshot's.
 */
export const openContent = async (
  keys: SealingKey[],
  { recordId, content }: DeepReadonly<{ recordId: RecordId; content: Record<string, unknown> }>,
): Promise<OpenedContent> => {
  const jwe = parseJwe(content.sealed);
  if (!jwe)
    throw new SealedContentError('malformed', `Record "${recordId}" is not sealed content.`);
  const key = keys.find(({ keyId }) => keyId === jwe.keyId);
  if (!key) {
    throw new SealedContentError(
      'unknown-key',
      `Record "${recordId}" is sealed with key "${jwe.keyId}", which was not given.`,
    );
  }
  const plaintext = await key.decrypt(jwe.ciphertext, jwe.params);
  if (!plaintext) {
    throw new SealedContentError(
      'not-authentic',
      `Record "${recordId}" was altered, or was not sealed with the key it names.`,
    );
  }
  const payload = parsePayload(plaintext);
  if (!payload) {
    throw new SealedContentError(
      'malformed',
      `Record "${recordId}" was sealed around something other than a Record's content.`,
    );
  }
  if (payload.recordId !== recordId) {
    throw new SealedContentError(
      'wrong-record',
      `Record "${recordId}" holds content sealed for "${payload.recordId}".`,
    );
  }
  return { typeId: payload.typeId, content: payload.content };
};
