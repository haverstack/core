# @haverstack/conformance-fixtures

Request/response fixtures for the Haverstack API wire format, for people implementing a stack server.

The package is pure data: no test framework, adapter or server. Each fixture pairs a documented request with the response a server must give, and you check them against your own HTTP handlers with whatever test runner you use. [`@haverstack/adapter-api`](https://www.npmjs.com/package/@haverstack/adapter-api) tests its client against the same data.

If you are writing a storage adapter, use [`@haverstack/adapter-conformance`](https://www.npmjs.com/package/@haverstack/adapter-conformance) instead. It is a runnable vitest suite for the storage adapter contract, not the HTTP one.

> **Status:** Early development. APIs are unstable.

## Installation

```sh
npm install --save-dev @haverstack/conformance-fixtures
```

## Usage

Loop over the fixtures in your server's tests. This example uses vitest; `startServer` and `expectBody` stand for your own test helpers:

```ts
import { describe, expect, test } from 'vitest';
import { allConformanceFixtures } from '@haverstack/conformance-fixtures';
import { expectBody, startServer } from './helpers.js';

describe('wire format', () => {
  for (const fixture of allConformanceFixtures) {
    test(fixture.name, async () => {
      // Seeds the state this fixture assumes, and picks the session it is sent as.
      const { baseUrl, authHeaders } = await startServer(fixture.name);

      const res = await fetch(`${baseUrl}${fixture.path}`, {
        method: fixture.method,
        headers: {
          ...authHeaders,
          ...(fixture.requestBody !== undefined && { 'Content-Type': 'application/json' }),
          ...fixture.requestHeaders,
        },
        body: fixture.requestBody === undefined ? undefined : JSON.stringify(fixture.requestBody),
      });

      expect(res.status).toBe(fixture.responseStatus);
      if (fixture.responseBody !== undefined) {
        expectBody(await res.json(), fixture.responseBody);
      }
    });
  }
});
```

- **Prior state is yours to set up.** Read each fixture's `description` for what it pins and what it assumes. Fixtures can assume different states for the same request, so seed each one separately.
- **Some values are the server's to choose**, such as tokens, nonces and timestamps it assigns. Have `expectBody` compare those by shape.
- **Every fixture assumes a valid bearer token** unless its description says otherwise. `authChallengeFixtures` and `authTokenFixtures` are sent without one, and their signatures verify only if your server's configured origin is `AUTH_FIXTURE_ORIGIN`.

Each endpoint's fixtures are also exported on their own, such as `createRecordFixtures` and `queryRecordsFixtures`.

### Fixtures with other shapes

`allConformanceFixtures` holds only plain JSON request/response pairs. Import these separately:

| Export                                                                                                             | What it pins                                                   |
| ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| `authSequenceFixtures`, `deleteRecordSequenceFixtures`, `getRecordSequenceFixtures`, `getVersionsSequenceFixtures` | `steps` applied in order to one server, such as a nonce replay |
| `attachmentUploadFixtures`, `attachmentDownloadFixtures`                                                           | Binary uploads, and download response headers                  |
| `changeFeedFixtures`, `changeFeedSequenceFixtures`                                                                 | The change feed's event stream                                 |

Passing every fixture doesn't make a server safe: some requirements concern state or configuration that no fixture can check. See the [Server implementation checklist](https://github.com/haverstack/core/blob/main/docs/spec/wire-format.md#server-implementation-checklist), and the [wire format](https://github.com/haverstack/core/blob/main/docs/spec/wire-format.md) for the full contract.

## License

[CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/) — public domain.

## Monorepo

Part of [haverstack/core](https://github.com/haverstack/core).
