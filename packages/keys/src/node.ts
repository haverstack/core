/**
 * @haverstack/keys/node
 * -------------------------------------------------------
 * The Node default: one JWK file per key, readable by its owner only. The
 * key is not encrypted, so this is the floor for custody and not more: any
 * process running as the same user can read it. An entry point of its own
 * because it needs the filesystem.
 */

import { mkdir, open, readFile, rm } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { DeepReadonly } from '@haverstack/core';
import {
  exportDidPrivateKeyJwk,
  generateDidKeypair,
  importDidPrivateKeyJwk,
} from '@haverstack/core/did';
import type { DidKeypair } from '@haverstack/core/did';
import { didCredentialFromKeypair } from '@haverstack/core/wire';
import { KeyStoreError } from './errors.js';
import type { KeyStore, StoredKey } from './key-store.js';
import { keypairFromPrivateKey } from './seed.js';

export type FileKeyStoreOptions = {
  /** The file a named key lives in. Its directory is created if it doesn't exist. */
  path: (name: string) => string;
};

/** Opens a file only by creating it, so a caller holding the handle knows the file is its own. */
const openNew = async (path: string): Promise<FileHandle> => {
  try {
    return await open(path, 'wx', 0o600);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    throw new KeyStoreError('key-exists', `A file already exists at ${path}`);
  }
};

export class FileKeyStore implements KeyStore {
  private readonly path: (name: string) => string;

  constructor(options: DeepReadonly<FileKeyStoreOptions>) {
    this.path = options.path;
  }

  async create(name: string): Promise<StoredKey> {
    const keypair = await generateDidKeypair();
    const jwk = JSON.stringify(await exportDidPrivateKeyJwk(keypair.privateKey));
    const path = this.path(name);
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    const file = await openNew(path);
    try {
      await file.writeFile(jwk);
      await file.sync();
      await file.close();
    } catch (err) {
      // A cleanup that fails too must not hide the error that led to it.
      await file.close().catch(() => undefined);
      await rm(path, { force: true }).catch(() => undefined);
      throw err;
    }
    return didCredentialFromKeypair(keypair);
  }

  async get(name: string): Promise<StoredKey | null> {
    const path = this.path(name);
    let text: string;
    try {
      text = await readFile(path, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
    let keypair: DidKeypair;
    try {
      keypair = await keypairFromPrivateKey(await importDidPrivateKeyJwk(JSON.parse(text)));
    } catch {
      // The cause is dropped: a JSON.parse error quotes the text, which may be key material.
      throw new KeyStoreError('invalid-key', `Not an Ed25519 private key JWK: ${path}`);
    }
    return didCredentialFromKeypair(keypair);
  }

  async delete(name: string): Promise<void> {
    await rm(this.path(name), { force: true });
  }
}
