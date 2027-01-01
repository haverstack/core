---
'@haverstack/core': patch
---

Content that contains itself more than once is refused promptly with a `StackValidationError` naming the circular reference, instead of appearing to hang the write.

`patchContent()` checks a patch's size after its content, as `create()` does. A patch that is both invalid and larger than `limits.contentBytes` now rejects with `StackValidationError` rather than `StackPayloadTooLargeError`.
