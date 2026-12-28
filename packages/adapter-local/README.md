# @haverstack/adapter-local

Local storage for a Haverstack stack: records in a SQLite file, attachments on disk beside it.

Choose it when one process holds the stack itself, whether that is a single app embedding it or a server that other apps connect to. It covers both halves of storage, so it is the only adapter most local uses need.

> **Status:** Early development. APIs are unstable.

## Installation

```sh
npm install @haverstack/core @haverstack/adapter-local
```

Requires Node 22.5 or later.

## Usage

```ts
import { Stack } from '@haverstack/core';
import { generateDidKeypair, exportDidPrivateKeyJwk } from '@haverstack/core/did';
import { LocalAdapter } from '@haverstack/adapter-local';
import { writeFile } from 'node:fs/promises';

// The first run creates the stack, and an identity to own it. Later runs open
// the stack that is there and never call the ownerEntityId function.
const adapter = await LocalAdapter.open({
  path: './my-stack.db',
  create: 'ifMissing',
  ownerEntityId: async () => {
    const { did, privateKey } = await generateDidKeypair();
    const jwk = await exportDidPrivateKeyJwk(privateKey);
    await writeFile('./my-stack.key.json', JSON.stringify(jwk), { mode: 0o600 });
    return did;
  },
});

const stack = await Stack.open(adapter, { ownerProfile: { name: 'Jane Smith' } });

// Define types, then read and write records.

await stack.close();
```

**The private key is your app's to keep.** The adapter stores only the public DID, and a lost key can't be recovered from the stack. The file above is the minimum for local development; see [Key custody](https://github.com/haverstack/core/blob/main/README.md#key-custody) for where the key belongs on each platform.

`create` defaults to `'never'`, which opens an existing stack and fails if there is none. See [Construction](https://github.com/haverstack/core/blob/main/docs/spec/adapters.md#construction) for the other modes and how the owner is checked.

The [quick start](https://github.com/haverstack/core/blob/main/README.md#quick-start) goes on to define a type and work with its records.

### What it writes

| Path                               | Holds                                                            |
| ---------------------------------- | ---------------------------------------------------------------- |
| `my-stack.db`                      | Records, types, versions and associations                        |
| `attachments/`, in the same folder | Attachment bytes, each file named by the SHA-256 of its contents |
| `my-stack.db.tokens`               | Bearer tokens, created only if a server uses the token methods   |

Give each stack a folder of its own: two databases in one folder would share an `attachments/` directory, and collecting garbage in one stack would delete the other's files.

### One process at a time

**One process owns a stack file at a time.** `open()` takes a lock beside the database and fails while another live process holds it; `stack.close()` releases it.

**Direct file access is full trust.** Permissions and grants aren't checked at this layer, so don't share a stack by pointing several apps at its file. Run a server that owns the file, and connect each app to it through [`@haverstack/adapter-api`](https://www.npmjs.com/package/@haverstack/adapter-api). See [Concurrency & storage ownership](https://github.com/haverstack/core/blob/main/docs/spec/adapters.md#concurrency--storage-ownership).

### Other backends

`LocalAdapter` pairs [`@haverstack/record-adapter-sqlite`](https://www.npmjs.com/package/@haverstack/record-adapter-sqlite) with [`@haverstack/blob-adapter-disk`](https://www.npmjs.com/package/@haverstack/blob-adapter-disk). To keep attachments elsewhere, such as in S3, combine the record adapter with another blob adapter.

## License

[CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/) — public domain.

## Monorepo

Part of [haverstack/core](https://github.com/haverstack/core).
