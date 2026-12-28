---
'@haverstack/core': minor
---

Seal the content of the few Records a group would rather its host couldn't read. The new `@haverstack/core/seal` encrypts content in the client as a standard JWE (`dir`, `A256GCM`), so any client holding the key can open it. `sealContent(key, { recordId, type, content })` validates content against its Type and seals it for one Record; `openContent(keys, { recordId, content })` returns `{ typeId, content }`, or throws `SealedContentError` with the code `malformed`, `unknown-key`, `not-authentic` or `wrong-record`. A sealed Record is stored under an ordinary Type whose schema is `SEALED_SCHEMA`, which `isSealedType()` recognizes. A `SealingKey` is a key id and two callbacks, so core never holds the key; `generateSealingKeyBytes()`, `sealingKeyFromBytes()` and `sealingKeyId()` cover a key held in process. Servers and adapters need no change.
