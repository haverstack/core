/**
 * @haverstack/keys/node
 * -------------------------------------------------------
 * The Node default: one JWK file per key, readable by its owner only. The
 * key is not encrypted, so this is the floor for custody and not more: any
 * process running as the same user can read it. An entry point of its own
 * because it needs the filesystem.
 */

import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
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
    // A mode applies only to a file being created, so the key goes into a new
    // one: writing over an existing file would keep that file's mode.
    const tempPath = `${path}.tmp-${randomUUID()}`;
    try {
      await writeFile(tempPath, jwk, { mode: 0o600, flag: 'wx', flush: true });
      await rename(tempPath, path);
    } catch (err) {
      await rm(tempPath, { force: true });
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
