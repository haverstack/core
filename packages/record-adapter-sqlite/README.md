# @haverstack/record-adapter-sqlite

Stores a Haverstack stack's records in a SQLite file, using Node's built-in `node:sqlite`, so there is nothing native to compile.

It handles records only, with their types, versions and associations; a blob adapter holds attachment bytes. Choose it to pair SQLite records with a blob store of your choice. For attachments on local disk, [`@haverstack/adapter-local`](https://www.npmjs.com/package/@haverstack/adapter-local) already combines the two.

> **Status:** Early development. APIs are unstable.

## Installation

```sh
npm install @haverstack/core @haverstack/record-adapter-sqlite
```

Requires Node 22.5 or later. Install a blob adapter too, such as [`@haverstack/blob-adapter-s3`](https://www.npmjs.com/package/@haverstack/blob-adapter-s3) or [`@haverstack/blob-adapter-disk`](https://www.npmjs.com/package/@haverstack/blob-adapter-disk).

## Usage

Open the record adapter, then join it to a blob adapter with `combineAdapters()`:

```ts
import { Stack } from '@haverstack/core';
import { combineAdapters } from '@haverstack/core/adapter';
import { NativeSQLiteRecordAdapter } from '@haverstack/record-adapter-sqlite';
import { S3BlobAdapter } from '@haverstack/blob-adapter-s3';

const record = await NativeSQLiteRecordAdapter.open({
  path: '/var/lib/my-app/stack.db',
  create: 'ifMissing',
  ownerEntityId: 'did:key:z6Mk...', // the DID of the stack's owner
});
const blob = new S3BlobAdapter({ bucket: 'my-stack-blobs', region: 'us-east-1' });

const stack = await Stack.open(combineAdapters({ record, blob }));

await stack.close();
```

`create` defaults to `'never'`, which opens an existing store and fails if there is none. See [Construction](https://github.com/haverstack/core/blob/main/docs/spec/adapters.md#construction) for the other modes and how the owner is checked.

**One process owns a stack file at a time.** `open()` takes a lock beside the database and fails while another live process holds it. Apps that share a stack go through a server; see [Concurrency & storage ownership](https://github.com/haverstack/core/blob/main/docs/spec/adapters.md#concurrency--storage-ownership).

### Bearer tokens for a server

`NativeTokenStore` keeps the bearer tokens a server issues, stored as hashes. It uses a file of its own, so a copy of the stack's database carries no credentials.

```ts
import { NativeTokenStore, defaultTokenStorePath } from '@haverstack/record-adapter-sqlite';

const tokens = await NativeTokenStore.open({
  path: defaultTokenStorePath('/var/lib/my-app/stack.db'), // stack.db.tokens
});

const did = 'did:key:z6Mk...'; // who the token authenticates
const { id, token } = await tokens.createToken(
  { principalId: did, subjectId: did },
  { label: 'laptop' },
);

const session = await tokens.lookupToken(token); // null if unknown, expired or revoked
await tokens.revokeToken(id);
await tokens.close();
```

`Stack.asActor()` takes the session as it is. See [The session a token names](https://github.com/haverstack/core/blob/main/docs/spec/wire-format.md#the-session-a-token-names).

## License

[CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/) — public domain.

## Monorepo

Part of [haverstack/core](https://github.com/haverstack/core).
