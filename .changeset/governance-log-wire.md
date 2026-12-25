---
'@haverstack/core': minor
'@haverstack/adapter-api': minor
'@haverstack/wire-types': minor
'@haverstack/conformance-fixtures': minor
---

The governance log is served over the wire. The new `GET /governance` takes `after` and `limit` and answers `{ entries, cursor }`. A server may return a page shorter than the `limit` asked for, and `cursor` is `null` only at the end of the log. It answers `403` to a requester who may not read the log, `404` when no roster is designated (or the requester may not learn of it), and `400` for a bad window. A server must add the endpoint, and one built on core answers it from `ScopedStack.getGovernanceLog()`.

`APIAdapter.getGovernanceLog()` calls it and follows the cursor, so a member connected to a server gets the same log a local caller does. `@haverstack/core/wire` exports `parseGovernanceLogParams()`, `@haverstack/wire-types` exports `WireGovernanceLogEntry`, `WireGovernanceLogResponse` and `serializeGovernanceLogEntry()`, and `@haverstack/conformance-fixtures` exports `getGovernanceLogFixtures`. An adapter may implement the optional `getGovernanceLog()` on `StackRecordAdapter`, and `Stack` then asks it instead of reading the journals.
