# @haverstack/blob-adapter-s3

Stores a Haverstack stack's attachment bytes in Amazon S3 or an S3-compatible store such as Cloudflare R2.

It handles blobs only; a record adapter holds everything else. Choose it when attachments should live in object storage rather than on the machine that runs the stack. To keep them on local disk, use [`@haverstack/blob-adapter-disk`](https://www.npmjs.com/package/@haverstack/blob-adapter-disk).

> **Status:** Early development. APIs are unstable.

## Installation

```sh
npm install @haverstack/core @haverstack/blob-adapter-s3
```

Install a record adapter too, such as [`@haverstack/record-adapter-sqlite`](https://www.npmjs.com/package/@haverstack/record-adapter-sqlite) on Node or [`@haverstack/record-adapter-do-sqlite`](https://www.npmjs.com/package/@haverstack/record-adapter-do-sqlite) on Cloudflare Workers.

## Usage

Construct the adapter with a bucket, then join it to a record adapter with `combineAdapters()`:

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

- **Blobs are content-addressed.** Each object's key is the SHA-256 of its contents, so identical bytes are stored once.
- **Give each stack a bucket of its own, written by one process.** The adapter takes no lock, and stacks sharing a bucket would each treat the others' files as garbage to collect. See [Concurrency & storage ownership](https://github.com/haverstack/core/blob/main/docs/spec/adapters.md#concurrency--storage-ownership).

Apps store and read files through the stack; see [Attachments](https://github.com/haverstack/core/blob/main/docs/spec/attachments.md).

### S3-compatible stores

Set `endpoint` and `forcePathStyle`. For Cloudflare R2:

```ts
import { S3BlobAdapter } from '@haverstack/blob-adapter-s3';

const blob = new S3BlobAdapter({
  bucket: 'my-stack-blobs',
  region: 'auto',
  endpoint: 'https://<account-id>.r2.cloudflarestorage.com',
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID!,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
  },
});
```

On Cloudflare Workers, the adapter needs two Wrangler settings, `nodejs_compat` and an alias for the AWS SDK's XML parser. The [`@haverstack/record-adapter-do-sqlite`](https://www.npmjs.com/package/@haverstack/record-adapter-do-sqlite) README shows both.

### Options

| Option           | Purpose                                                                                                        |
| ---------------- | -------------------------------------------------------------------------------------------------------------- |
| `bucket`         | Bucket to store blobs in. Required.                                                                            |
| `region`         | AWS region.                                                                                                    |
| `endpoint`       | URL of an S3-compatible store.                                                                                 |
| `forcePathStyle` | Puts the bucket in the URL's path rather than its hostname.                                                    |
| `credentials`    | Credentials for the AWS SDK. Without them, the SDK looks in its usual places.                                  |
| `client`         | An `S3Client` you configured yourself, for control over retries and the like. Replaces the four options above. |

The credentials need to read, write, delete and list objects in the bucket.

## License

[CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/) — public domain.

## Monorepo

Part of [haverstack/core](https://github.com/haverstack/core).
