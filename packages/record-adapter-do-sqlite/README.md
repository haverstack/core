# @haverstack/record-adapter-do-sqlite

Stores a Haverstack stack's records in the SQLite storage of a Cloudflare Durable Object. Choose it to host a stack on Workers.

**It runs only inside a Durable Object with SQLite storage.** On Node, use [`@haverstack/record-adapter-sqlite`](https://www.npmjs.com/package/@haverstack/record-adapter-sqlite). It handles records only, with their types, versions and associations; a blob adapter holds attachment bytes.

> **Status:** Early development. APIs are unstable.

## Installation

```sh
npm install @haverstack/core @haverstack/record-adapter-do-sqlite
```

Install a blob adapter that works without a local disk too, such as [`@haverstack/blob-adapter-s3`](https://www.npmjs.com/package/@haverstack/blob-adapter-s3), which can store attachments in Cloudflare R2.

## Usage

Open the adapter on the object's `ctx.storage`, then join it to a blob adapter with `combineAdapters()`:

```ts
import { DurableObject } from 'cloudflare:workers';
import { Stack } from '@haverstack/core';
import { combineAdapters } from '@haverstack/core/adapter';
import { DoSQLiteRecordAdapter } from '@haverstack/record-adapter-do-sqlite';
import { S3BlobAdapter } from '@haverstack/blob-adapter-s3';

interface Env {
  OWNER_DID: string; // the DID of the stack's owner
  R2_ENDPOINT: string; // https://<account-id>.r2.cloudflarestorage.com
  R2_ACCESS_KEY_ID: string;
  R2_SECRET_ACCESS_KEY: string;
}

export class StackObject extends DurableObject<Env> {
  private stack!: Stack;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Holds back requests until the stack is open.
    ctx.blockConcurrencyWhile(async () => {
      const record = await DoSQLiteRecordAdapter.open(ctx.storage, {
        ownerEntityId: env.OWNER_DID,
      });
      const blob = new S3BlobAdapter({
        bucket: 'my-stack-blobs',
        region: 'auto',
        endpoint: env.R2_ENDPOINT,
        forcePathStyle: true,
        credentials: {
          accessKeyId: env.R2_ACCESS_KEY_ID,
          secretAccessKey: env.R2_SECRET_ACCESS_KEY,
        },
      });
      this.stack = await Stack.open(combineAdapters({ record, blob }));
    });
  }
}
```

Declare the class under `new_sqlite_classes` in your Wrangler config, which is what gives it SQLite storage:

```jsonc
{
  "compatibility_flags": ["nodejs_compat"],
  "alias": { "@aws-sdk/xml-builder": "@aws-sdk/xml-builder/dist-cjs/index.js" },
  "durable_objects": {
    "bindings": [{ "name": "STACK", "class_name": "StackObject" }],
  },
  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["StackObject"] }],
}
```

The first two settings are for `S3BlobAdapter`, not this package. It imports `node:crypto`, which needs `nodejs_compat`. On Workers the AWS SDK otherwise picks an XML parser that needs the browser's `DOMParser`, so reading a missing file or listing blobs fails; the alias selects its Node parser. If your package manager doesn't hoist dependencies, install `@aws-sdk/xml-builder` directly for the alias to resolve.

- **There is no `create` option.** `open()` creates the store on first use and opens it after that. A string `ownerEntityId` is checked against an existing store's owner. See [Construction](https://github.com/haverstack/core/blob/main/docs/spec/adapters.md#construction).
- **Each Durable Object holds one stack.** The platform runs one instance per object id, so the adapter needs no lock. See [Concurrency & storage ownership](https://github.com/haverstack/core/blob/main/docs/spec/adapters.md#concurrency--storage-ownership).
- **Give each stack a bucket of its own.** Stacks sharing one would each treat the others' files as garbage to collect.

## License

[CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/) — public domain.

## Monorepo

Part of [haverstack/core](https://github.com/haverstack/core).
