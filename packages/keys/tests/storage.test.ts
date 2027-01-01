import { mkdir, mkdtemp, open, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { DidKeypair } from '@haverstack/core/did';
import {
  exportDidPrivateKeyJwk,
  generateDidKeypair,
  verifyDidSignature,
} from '@haverstack/core/did';
import { didCredentialFromKeypair } from '@haverstack/core/wire';
import { FileKeyStore } from '../src/node.js';
import { IndexedDBKeyStore, KeyStoreError, credentialFromStore } from '../src/store.js';
import type { KeyStore, StoredKey } from '../src/store.js';

const payload = new TextEncoder().encode('payload');

const expectSigns = async ({ did, sign }: StoredKey): Promise<void> => {
  expect(await verifyDidSignature(did, await sign(payload), payload)).toBe(true);
};

class MemoryKeyStore implements KeyStore {
  private readonly keys = new Map<string, StoredKey>();

  async create(name: string): Promise<StoredKey> {
    const key = didCredentialFromKeypair(await generateDidKeypair());
    if (this.keys.has(name)) throw new KeyStoreError('key-exists', `"${name}" is taken.`);
    this.keys.set(name, key);
    return key;
  }

  async get(name: string): Promise<StoredKey | null> {
    return this.keys.get(name) ?? null;
  }

  async delete(name: string): Promise<void> {
    this.keys.delete(name);
  }
}

let dir: string;
const pathOf = (name: string): string => join(dir, 'keys', `${name}.jwk.json`);
const fileStore = (): KeyStore => new FileKeyStore({ path: pathOf });

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'haverstack-keys-'));
  vi.stubGlobal('indexedDB', new IDBFactory());
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await rm(dir, { recursive: true });
});

describe.each<[string, () => KeyStore]>([
  ['IndexedDBKeyStore', () => new IndexedDBKeyStore()],
  ['FileKeyStore', fileStore],
  ['a caller-supplied store', () => new MemoryKeyStore()],
])('%s', (_name, open) => {
  test("a credential signs, and the signature verifies against the credential's DID", async () => {
    const store = open();
    const created = await store.create('device');
    await expectSigns(created);
    const credential = await credentialFromStore(store, 'device');
    expect(credential.did).toBe(created.did);
    await expectSigns(credential);
  });

  test('a credential holds a DID and a signer and nothing else', async () => {
    const store = open();
    await store.create('device');
    expect(Object.keys(await credentialFromStore(store, 'device'))).toEqual(['did', 'sign']);
  });

  test('names hold separate keys', async () => {
    const store = open();
    const a = await store.create('a');
    const b = await store.create('b');
    expect(a.did).not.toBe(b.did);
    expect((await store.get('a'))?.did).toBe(a.did);
    expect((await store.get('b'))?.did).toBe(b.did);
  });

  test('creating a key under a taken name is refused, and the first key stays', async () => {
    const store = open();
    const { did } = await store.create('device');
    await expect(store.create('device')).rejects.toMatchObject({
      name: 'KeyStoreError',
      code: 'key-exists',
    });
    expect((await store.get('device'))?.did).toBe(did);
  });

  test('deleting a key and creating it again gives a new key', async () => {
    const store = open();
    const first = await store.create('device');
    await store.delete('device');
    const second = await store.create('device');
    expect(second.did).not.toBe(first.did);
    expect((await store.get('device'))?.did).toBe(second.did);
  });

  test('a deleted or unknown key is null, and no credential is made for it', async () => {
    const store = open();
    await store.create('device');
    await store.delete('device');
    await store.delete('never-created');
    expect(await store.get('device')).toBeNull();
    await expect(credentialFromStore(store, 'device')).rejects.toMatchObject({
      name: 'KeyStoreError',
      code: 'no-key',
    });
  });
});

test.each<[string, () => KeyStore]>([
  ['IndexedDBKeyStore', () => new IndexedDBKeyStore()],
  ['FileKeyStore', fileStore],
])('%s: of two simultaneous creates, one makes the key and one is refused', async (_name, open) => {
  const results = await Promise.allSettled([open().create('device'), open().create('device')]);
  const created = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value.did] : []));
  const refused = results.flatMap((r) => (r.status === 'rejected' ? [r.reason] : []));
  expect(refused).toEqual([expect.objectContaining({ name: 'KeyStoreError', code: 'key-exists' })]);
  expect(created).toEqual([(await open().get('device'))?.did]);
});

describe('IndexedDBKeyStore', () => {
  const storedKeypair = (): Promise<DidKeypair> =>
    new Promise((resolve, reject) => {
      const open = indexedDB.open('haverstack-keys');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const get = open.result.transaction('keys').objectStore('keys').get('device');
        get.onerror = () => reject(get.error);
        get.onsuccess = () => resolve(get.result);
      };
    });

  test('the stored private key cannot be exported', async () => {
    await new IndexedDBKeyStore().create('device');
    const { privateKey } = await storedKeypair();
    expect(privateKey.type).toBe('private');
    expect(privateKey.extractable).toBe(false);
    for (const format of ['jwk', 'pkcs8'] as const) {
      await expect(crypto.subtle.exportKey(format, privateKey)).rejects.toMatchObject({
        name: expect.stringMatching(/^InvalidAccess/),
      });
    }
  });

  test('a new store object over the same IndexedDB has the same key', async () => {
    const { did } = await new IndexedDBKeyStore().create('device');
    const credential = await credentialFromStore(new IndexedDBKeyStore(), 'device');
    expect(credential.did).toBe(did);
    await expectSigns(credential);
  });

  test('a failure other than a taken name passes through unchanged', async () => {
    const failure = new DOMException('The disk is full.', 'QuotaExceededError');
    vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementationOnce(() => {
      throw failure;
    });
    await expect(new IndexedDBKeyStore().create('device')).rejects.toBe(failure);
  });

  test('databases hold separate keys', async () => {
    await new IndexedDBKeyStore({ database: 'one' }).create('device');
    expect(await new IndexedDBKeyStore({ database: 'two' }).get('device')).toBeNull();
  });
});

describe('FileKeyStore', () => {
  const modeOf = async (path: string): Promise<number> => (await stat(path)).mode & 0o777;

  test('a new key file has mode 0600', async () => {
    await fileStore().create('device');
    expect(await modeOf(pathOf('device'))).toBe(0o600);
  });

  test('an existing file that is not a key is refused, unchanged and unquoted', async () => {
    await mkdir(join(dir, 'keys'));
    await writeFile(pathOf('device'), 'secret text');
    const refusal = await fileStore()
      .create('device')
      .catch((err: unknown) => err);
    expect(refusal).toMatchObject({ name: 'KeyStoreError', code: 'key-exists' });
    expect((refusal as Error).message).not.toContain('secret');
    expect(await readFile(pathOf('device'), 'utf8')).toBe('secret text');
  });

  test('a write that fails leaves no file behind and rejects with its own error', async () => {
    const probe = await open(join(dir, 'probe'), 'w');
    await probe.close();
    const failure = new Error('The disk is full.');
    vi.spyOn(Object.getPrototypeOf(probe), 'sync').mockRejectedValueOnce(failure);
    await expect(fileStore().create('device')).rejects.toBe(failure);
    expect(await readdir(join(dir, 'keys'))).toEqual([]);
  });

  test('creating a key leaves no other file behind', async () => {
    await fileStore().create('device');
    expect(await readdir(join(dir, 'keys'))).toEqual(['device.jwk.json']);
  });

  test('a new store object over the same path has the same key', async () => {
    const { did } = await fileStore().create('device');
    const credential = await credentialFromStore(fileStore(), 'device');
    expect(credential.did).toBe(did);
    await expectSigns(credential);
  });

  test("the file is core's exported JWK, whoever wrote it", async () => {
    const { did, privateKey } = await generateDidKeypair();
    const jwk = await exportDidPrivateKeyJwk(privateKey);
    await fileStore().create('device');
    const written = JSON.parse(await readFile(pathOf('device'), 'utf8'));
    expect(Object.keys(written).sort()).toEqual(Object.keys(jwk).sort());
    await writeFile(pathOf('device'), JSON.stringify(jwk));
    expect((await fileStore().get('device'))?.did).toBe(did);
  });

  test('a file that is not a key is refused without quoting it', async () => {
    await fileStore().create('device');
    await writeFile(pathOf('device'), 'secret text');
    const refusal = await fileStore()
      .get('device')
      .catch((err: unknown) => err);
    expect(refusal).toMatchObject({ name: 'KeyStoreError', code: 'invalid-key' });
    expect((refusal as Error).message).not.toContain('secret');
    expect((refusal as Error).cause).toBeUndefined();
  });
});
