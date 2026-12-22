---
'@haverstack/core': patch
---

The README's reading-list example requests `_attachment` in its manifest, since uploads are `_attachment` records and `putAttachment()` is refused without a create grant. It also says which query reports newer-version records where: an unfiltered one in `misfits`, a content filter or sort through `skipped.newer`. The manifest is typed `DeepReadonly<AppManifest>`, so the example compiles with type handles in `types`.
