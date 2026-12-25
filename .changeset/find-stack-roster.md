---
'@haverstack/core': minor
'@haverstack/adapter-api': minor
'@haverstack/wire-types': minor
'@haverstack/conformance-fixtures': minor
---

Members can find the stack's own roster. The new `getStackRoster()` on `StackClient` returns the `_group` record that `_config.rosterId` names, or `null` when none is designated or the caller cannot read it. `ScopedStack` gates and presents it as `get()` does. Being designated gives nobody read access, so a group its members should see needs a `read` permission of its own.

Over the wire it is the new `GET /roster`, which answers with the record, or `404` when there is no roster the caller can read. `APIAdapter.getStackRoster()` calls it, `@haverstack/wire-types` exports `WireRosterResponse`, and `@haverstack/conformance-fixtures` exports `getRosterFixtures`. A server must add the endpoint. An adapter may implement the optional `getStackRoster()` on `StackRecordAdapter`, and `Stack` then asks it instead of reading `_config`.
