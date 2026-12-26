---
'@haverstack/adapter-api': minor
---

`APIAdapter` reports a page whose `cursor` cannot be followed. When a server left `cursor` out of a page, or sent one that did not move the read on, `getVersions()`, `getJournal()` and `listBlobs()` returned what they had read so far as if it were the whole list. They now throw an `APIAdapterError` naming the endpoint, as `getGovernanceLog()` does. A server must answer `cursor: null` on the last page. A `limit` below 1 passed straight to one of these methods is now sent for the server to refuse, rather than answered with an empty list.
