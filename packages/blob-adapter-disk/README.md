# @haverstack/blob-adapter-disk

Stores a Haverstack stack's attachment bytes as files in a local directory.

It handles blobs only; a record adapter holds everything else. Choose it to pair files on disk with a record adapter of your choice. For SQLite records, [`@haverstack/adapter-local`](https://www.npmjs.com/package/@haverstack/adapter-local) already combines the two.

> **Status:** Early development. APIs are unstable.

## Installation

```sh
npm install @haverstack/core @haverstack/blob-adapter-disk
```

Install a record adapter too, such as [`@haverstack/record-adapter-sqlite`](https://www.npmjs.com/package/@haverstack/record-adapter-sqlite).

## Usage

Construct the adapter with a directory, then join it to a record adapter with `combineAdapters()`:

```ts
import { Stack } from '@haverstack/core';
import { combineAdapters } from '@haverstack/core/adapter';
import { NativeSQLiteRecordAdapter } from '@haverstack/record-adapter-sqlite';
import { DiskBlobAdapter } from '@haverstack/blob-adapter-disk';

const record = await NativeSQLiteRecordAdapter.open({
  path: '/var/lib/my-app/stack.db',
  create: 'ifMissing',
  ownerEntityId: 'did:key:z6Mk...', // the DID of the stack's owner
});
const blob = new DiskBlobAdapter({ dir: '/mnt/media/my-app-blobs' });

const stack = await Stack.open(combineAdapters({ record, blob }));

await stack.close();
```

`dir` is the only option. The directory is created if it doesn't exist.

- **Blobs are content-addressed.** Each file is named by the SHA-256 of its contents, so identical bytes are stored once.
- **A crash can't leave a partial blob.** Bytes are written to a temporary file, then renamed into place.
- **Give each stack a directory of its own, written by one process.** The adapter takes no lock, and stacks sharing a directory would each treat the others' files as garbage to collect. See [Concurrency & storage ownership](https://github.com/haverstack/core/blob/main/docs/spec/adapters.md#concurrency--storage-ownership).

Apps store and read files through the stack; see [Attachments](https://github.com/haverstack/core/blob/main/docs/spec/attachments.md).

## License

[CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/) — public domain.

## Monorepo

Part of [haverstack/core](https://github.com/haverstack/core).
