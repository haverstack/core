# @haverstack/adapter-api

HTTP client for a Haverstack stack served by a remote or local server.

`APIAdapter` is a storage adapter that sends each operation to a stack server, for apps that reach a stack over the network instead of opening its storage themselves. Pass it to `Stack.open()` and the rest of the app uses the same `Stack` API as with any other adapter.

> **Status:** Early development. APIs are unstable.

## Installation

```sh
npm install @haverstack/adapter-api @haverstack/core
```

## Usage

```ts
import { APIAdapter } from '@haverstack/adapter-api';
import { Stack } from '@haverstack/core';
import { generateDidKeypair } from '@haverstack/core/did';
import { didCredentialFromKeypair } from '@haverstack/core/wire';

// The app's own identity. Generate it once, then store it and load it on later runs.
const appKeypair = await generateDidKeypair();

const adapter = await APIAdapter.open({
  url: 'https://stack.example.com',
  credential: didCredentialFromKeypair(appKeypair), // or your own { did, sign }
  ownerEntityId: 'did:key:z6Mk...', // the DID you expect to own this stack
});

const stack = await Stack.open(adapter);
```

`ownerEntityId` is optional. With it, `open()` throws `OwnerMismatchError` if the server reports a different owner, before the credential is used.

### Authentication

**`credential` is a signing callback, not a private key.** It is a `did` and a `sign(payload)` function, so the key can stay in a hardware key or behind a keychain prompt. `didCredentialFromKeypair()` builds one from a keypair held in memory.

The adapter performs the challenge–response handshake during `open()`. When the server later answers `401`, it runs the handshake again and retries the request once, so there is no token to obtain, store or refresh. See [Wire format § Authentication](https://github.com/haverstack/core/blob/main/docs/spec/wire-format.md#authentication).

If you already hold a bearer token, pass `token` instead of `credential`. The adapter can't renew it. Omit both for unauthenticated access.

### Plaintext URLs

A plaintext `http://` URL is refused with `APIAdapterInsecureUrlError` before anything is sent, because the token, the handshake and every record would travel in the clear. Loopback hosts (`localhost`, `127.x.x.x` and `::1`) are allowed, so a local server needs no extra option. Pass `allowInsecure: true` only if the connection is already private, such as a tunnel.

### Asking the owner for access

An app holding its own key can ask the stack's owner to approve its manifest, which lists the types it defines and the access it requests:

```ts
import type { AppManifest } from '@haverstack/core';

const manifest: AppManifest = {
  appId: 'com.example.notes',
  name: 'Notes',
  types: [
    {
      id: 'com.example.notes/note@1',
      name: 'Note',
      schema: { text: { kind: 'text', required: true } },
    },
  ],
  requests: [{ baseId: 'com.example.notes/note', actions: ['create', 'read-own', 'update-own'] }],
};

// Present only when the server advertises install requests.
if (!adapter.requestInstall) throw new Error('This stack takes no install requests');

const result = await adapter.requestInstall(manifest);
if (result.status === 'pending') {
  // Waiting for the owner. Send the same manifest again to check.
}
```

The result is `{ status: 'installed', install }` once the owner has approved that manifest for the app's key. See [App installs](https://github.com/haverstack/core/blob/main/docs/spec/apps.md#over-the-wire).

## License

[CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/) — public domain.

## Monorepo

Part of [haverstack/core](https://github.com/haverstack/core).
