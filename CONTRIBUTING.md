# Contributing to Haverstack

Thanks for working on this. This document covers how to get set up, what to run before you push, and the conventions the codebase already follows — the ones that aren't obvious from reading a single file.

---

## Setup

The repo is a [pnpm workspace](https://pnpm.io/workspaces). CI runs Node 22 and pnpm 11; match those locally.

```sh
pnpm install
```

---

## Before you push

Run all six, in this order:

```sh
pnpm run format:check   # or: pnpm run format, to fix in place
pnpm run check:refs
pnpm run lint
pnpm test
pnpm run build
pnpm run typecheck      # must come after build — see below
```

These mirror `.github/workflows/ci.yml` exactly, so a clean local run means a green PR.

**`pnpm run check:refs` checks that every spec reference resolves.** Section names are load-bearing in both directions — prose links to them as `](./file.md#anchor)`, code comments cite them as `docs/spec/<file>.md § Section` — and a renamed heading breaks both without breaking a build. The script reports every inbound reference a rename stranded, so the fix is to update them in the same change rather than to discover one later by following a dead link. Links from a package README to repo files are absolute (`https://github.com/haverstack/core/blob/main/…`), because the file is also read on npm, and `check:refs` enforces it.

**`pnpm run typecheck` requires `pnpm run build` first.** Packages import each other through their published entry points (`@haverstack/core`, `@haverstack/sqlite-shared`, …), which resolve to `dist/*.d.ts`. Without a build, those imports fail with `TS2307: Cannot find module '@haverstack/core'`, and every type that came through them degrades to `unknown` — producing a cascade of unrelated-looking errors (`TS18046: 'err' is of type 'unknown'`) in code that is perfectly fine. CI encodes this: its `typecheck` job declares `needs: build`. If you see a wall of `unknown` errors, check whether the _first_ error in the list is a missing module, and build before doing anything else.

**`pnpm test` does not need a build.** Each package's `vitest.config.ts` aliases `@haverstack/*` specifiers to the other package's `src/` files, so tests always run against current source rather than a stale `dist`. A new cross-package dependency needs a matching alias added to the dependent package's vitest config, or its tests will resolve to `dist` and behave inconsistently. Subpath specifiers (`@haverstack/core/testing`, `@haverstack/core/did`, `@haverstack/core/wire`, `@haverstack/core/seal`, `@haverstack/core/adapter`) each need their own alias entry pointing at the matching entry-point file, listed before the bare `@haverstack/core` entry so the more specific match wins.

---

## Commits and pull requests

Commit subjects follow [Conventional Commits](https://www.conventionalcommits.org/): `docs:`, `fix:`, `feat:`, optionally scoped — `fix(conformance-fixtures): …`. Write the subject in the imperative, and use the body to explain _why_ the change was made, not what the diff already shows.

Issue references (`#123`) belong in commit messages, PR titles, and PR bodies. They do **not** belong in code comments — see [Comments](#comments) below.

Work on a branch and open a PR; CI must be green before merge. The PR template asks whether the change needs a spec update — answer it, including when the answer is "no behavior change."

If you're an AI coding agent, [AGENTS.md](./AGENTS.md) is the condensed, checkable form of this document.

---

## Releasing

Versions and npm publishes are automated with [Changesets](https://github.com/changesets/changesets). Nobody edits a `version` field by hand, and nobody runs `npm publish`.

### Adding a changeset

```sh
pnpm changeset
```

Commit the file it writes under `.changeset/` alongside the change it describes. **Name only the packages you actually changed** — dependents follow automatically, per [the ripple rule](#the-ripple-rule). A PR with no user-visible effect needs no changeset.

[changeset-bot](https://github.com/apps/changeset-bot) comments on every PR saying whether a changeset is present. It is a reminder, not a gate: plenty of PRs correctly have none. It is installed on the repository and configured by nothing here.

### Without a checkout

**Actions → Add changeset → Run workflow.** Pick your PR's branch in the **Use workflow from** selector and the changeset commits straight to it; run it from `main` and it opens its own PR. changeset-bot's comment carries a link to the same thing in the web editor — the difference is only who writes the frontmatter.

Run it before your last push. A commit pushed by `GITHUB_TOKEN` triggers no workflows, so a changeset landing as the newest commit leaves required checks with nothing to run against. Closing and reopening the PR re-triggers them.

### Choosing a bump

Every package is on `0.x`, where semver puts breaking changes in the **minor** slot:

| Change                                                              | Bump           |
| ------------------------------------------------------------------- | -------------- |
| Bug fix, docs, internals — nothing a consumer can observe           | `patch`        |
| Renamed or removed exports, changed behavior, a new required option | `minor`        |
| Nothing ships — tests, CI, repo tooling                             | _no changeset_ |

**Don't select `major`.** It cuts a 1.0 release, which promises a stable code API (see [Backward compatibility](#backward-compatibility)), not something a single PR decides.

`@haverstack/sqlite-shared` is `private` and has no version to publish. Record a change to it against both packages that bundle it, `@haverstack/record-adapter-sqlite` and `@haverstack/record-adapter-do-sqlite`: each inlines its own copy at build time, so a change to sqlite-shared ships in both and belongs in both changelogs. Naming a private package beside a public one makes Changesets refuse the whole release plan, so `scripts/expand-changesets.mjs` drops the line first — changeset-bot's template is safe to commit unedited. A changeset naming _only_ private packages fails: it would release nowhere.

### The ripple rule

Packages depend on each other through `workspace:^`, and on `0.x` a caret accepts patches but not minors:

- **A `patch` moves nothing else.** `^0.11.1` already accepts `0.11.2`.
- **A `minor` moves every dependent by a `minor`.** `^0.11.1` rejects `0.12.0`, so each dependent is republished against it — and carries the break through to its own consumers.

`scripts/expand-changesets.mjs` applies the second rule during `pnpm run version:packages`, transitively and for every workspace dependency: a `minor` to `@haverstack/wire-types` minor-bumps `@haverstack/adapter-api` and `@haverstack/conformance-fixtures`. It reads "breaking" off each package's own version, so the rule still holds past 1.0. Preview with:

```sh
node scripts/expand-changesets.mjs --dry-run
```

### What CI does

`.github/workflows/release.yml` runs on every push to `main`:

- **Changesets pending** → opens and updates a `chore: version packages` PR applying them: versions bumped, `CHANGELOG.md` entries written, changeset files deleted.
- **None pending** → builds, runs `pnpm run verify:pack`, publishes with `changeset publish`, and tags each release.

A release is one reviewable PR, and merging it is the act of publishing. Whoever can merge to `main` can publish, which is why `main` is protected.

Then a second job, `publish-missing`, publishes anything `main` carries that the registry lacks — usually nothing, and skipped outright when the first job already published. It exists because that first question is asked of `main` as it stands, not of the PR being merged: a changeset landing while the version PR is open reads as "pending" for the push that merges it, so the versions that merge just committed are passed over and the run goes green having published nothing. `scripts/unpublished-packages.mjs` compares each publishable package against the registry and lists what is absent; the job publishes and tags it, so the skipped release goes out on the next push to `main` rather than waiting for someone to notice the registry is a version behind. It pushes tags but does not cut GitHub releases — those are `changesets/action`'s, and a release healed this way goes out untagged there.

It only runs when `changesets/action`'s own publish didn't happen (`needs.release.outputs.published != 'true'`). Running it unconditionally raced the registry read it depends on against the publish the first job had just made: `npm view` can trail a publish by several seconds, so the just-published version still reads as missing, and republishing it fails with npm's "Cannot publish over previously staged version" — a red run over a release that already went out fine.

A version skipped this way is gone for good: the next version PR bumps from what `main` says, so `0.35.0` never published means consumers go `0.34.0` → `0.36.0` with a `0.35.0` heading in the CHANGELOG and no tag. That is harmless — nobody could install it — and not worth hand-publishing to repair.

### How the publish authenticates

[npm trusted publishing](https://docs.npmjs.com/trusted-publishers/): a short-lived OIDC token, no `NPM_TOKEN` secret anywhere. Each published package carries a trusted publisher on npmjs.com:

| Field             | Value           |
| ----------------- | --------------- |
| Publisher         | GitHub Actions  |
| Organization/user | `haverstack`    |
| Repository        | `core`          |
| Workflow filename | `release.yml`   |
| Environment       | _(leave empty)_ |

Four things in `release.yml` are load-bearing:

- **`id-token: write`** — no OIDC token is minted without it.
- **No `registry-url` on `actions/setup-node`** — it writes an `.npmrc` referencing `${NODE_AUTH_TOKEN}`, a variable trusted publishing never sets. pnpm reaches the default registry without it.
- **pnpm 11** — `changeset publish` shells out to `pnpm publish`, and the OIDC exchange is an 11.x feature. From 11.13.0 it also sends each package's `README.md` to the registry as metadata, which is what the npm page shows. No setting is needed: `embedReadme` only adds a second copy to the packed `package.json`.
- **`changesets/action@v2`** — it reads which packages published from the `CHANGESETS_OUTPUT` file the CLI writes, and pairs with Changesets CLI v3. It is what pushes the git tags and cuts the GitHub releases after a publish.

Renaming the workflow file breaks every trusted publisher at once; each matches on the filename — which is also why `publish-missing` is a second job in `release.yml` rather than a workflow of its own.

Under **Settings → Actions → General**, _Allow GitHub Actions to create and approve pull requests_ must stay on, or the version PR is never opened.

**A new package** needs a non-empty `README.md` (`verify:pack` refuses a release without one), one manual publish (trusted publishing configures only on a package that exists), then its own trusted publisher and an entry in the `package` dropdown in `.github/workflows/changeset.yml`.

**To gate the publish on a human:** create a GitHub environment with required reviewers, add `environment:` to the release job, and name it in every trusted publisher. All three must agree.

### Releasing by hand

```sh
pnpm run version:packages   # expand, apply changesets, format
pnpm run release            # build, verify:pack, changeset publish
```

`version:packages` needs a `GITHUB_TOKEN` in the environment — the changelog generator links each entry to its PR.

---

## Comments

The convention this codebase follows, in order of how often it comes up:

**Comments answer _why_. The _how_ should be visible in the code itself.** If a comment is narrating what the next few lines do, delete it and let the code speak. If the code is hard enough to follow that it needs narration, that's usually a signal to simplify the code.

**Keep them short — four or five lines is the extreme case, not the target.** Anything needing more explanation than that links out to the spec instead of carrying the argument inline:

```ts
/**
 * `_group` records are managed, not merely written: only the owner or an
 * `admin` roster holder may mutate them — ordinary write permissions and
 * grants don't apply. See docs/spec/identity.md § Group.
 */
```

**File-top module comments are exempt.** A comment at the top of a file may be as long as it needs to be to explain what the module does and why it exists.

**No GitHub issue references.** An issue captured something that needed to change, and the change is now reflected in the spec and the code. A `(#106)` in a comment adds nothing a reader can act on, and it makes the source unreadable anywhere the issue tracker isn't at hand. If the rationale matters, state it or link to the spec section that holds it.

**No references to previous implementations.** Comments describe the code as it is now. Phrases like "the old two-call design", "this used to take a single page", or "before this fix" date the comment and describe code that no longer exists. State the invariant instead:

```ts
// Don't:
// The old two-call design could crash between the snapshot write and the
// mutation, leaving an orphan row that collided with every future snapshot.

// Do:
// A versions row at the record's own current version is an orphan: no
// legitimate snapshot carries that number, since a snapshot commits
// atomically with the bump past it.
```

The same applies to tests. A regression test's comment should say what invariant it pins, not what bug prompted it.

**If a rule needs more than a few lines to justify, it belongs in the spec.** Add the section, then link to it. Comments that duplicate spec prose drift out of sync with it.

---

## The spec is the source of truth

Design decisions live in [`docs/spec.md`](./docs/spec.md) and its sub-documents under [`docs/spec/`](./docs/spec/). Code comments link _to_ the spec; they don't restate it.

A change to observable behavior — an API contract, a permission rule, a wire shape, an error mapping — updates the spec in the same PR. If you find yourself writing a long comment to explain a rule that isn't in the spec, that's the signal the spec is missing a section.

When you link to a spec section from a comment, use the `docs/spec/<file>.md § Section` form and make sure the section actually exists. Section names are load-bearing; renaming a heading means updating the references to it.

**Prose describes the system as it is, not how it got there.** The [no-references-to-previous-implementations](#comments) rule is not only about code comments — it is the same rule, and it bites harder in the spec, because a spec is read by people deciding what to build against. "Relationship targets are in core now", "`relatedTo` used to require a `recordId`", "reconciliation is expected when #15 lands" all date the document and describe a system the reader cannot see. They also rot silently: the sentence stays true-sounding long after the change it refers to stopped being news.

```md
<!-- Don't: -->

The reference fabric this rests on is in core now. What remains outstanding is
the bridge.

<!-- Do: -->

Core carries the reference fabric: relationship targets that name a record in
someone else's stack, and a `relatedTo` filter that queries them. A bridge
carries its own translation table.
```

This applies to the Schema Commons ([`docs/commons/`](./docs/commons/)) as much as to `docs/spec/` — a design guide describing what a type means, not a record of how the type arrived at that meaning. Issue numbers in prose are usually the same mistake wearing a different hat: `#204` tells a reader nothing they can act on, and a document that sequences itself against open issues stops being true the moment one closes. Where the reasoning matters, state it.

**Name every trust asymmetry.** Where one party must trust another without proof, the spec says so, as [`docs/spec/wire-format.md` § Identity is trusted on transport](./docs/spec/wire-format.md#identity-is-trusted-on-transport) does for a server's claim about whose stack it serves.

**A default is a decision.** Where a caller or the spec says nothing, a default still governs, so the spec states the default and why. Opening a store defaults to `create: 'never'` ([`docs/spec.md` § Stack initialization](./docs/spec.md#stack-initialization)), and a field no schema mentions is refused ([`docs/spec/data-model.md` § Undeclared content fields](./docs/spec/data-model.md#undeclared-content-fields)).

---

## Backward compatibility

**Stored data survives upgrades; the code API may still change.**

### Free to change in place

The TypeScript API, the adapter contract, and the wire protocol carry no compatibility promise. Change them in place rather than carrying shims:

- No accepting an older call signature or wire shape "just in case".
- No deprecation cycles; delete the old thing.
- No `legacy` branches in decoders, and no `legacy` in prose. A third-party implementation of the wire protocol is _foreign_, not legacy — that distinction is real and worth keeping.

Note that this is about _our_ history, not about inputs we genuinely receive. Handling a foreign server's response shape, or a stack file written by another adapter, is current-behavior compatibility and stays.

### Stored data is kept

People keep real data in stacks, so what is already stored may not be stranded by a change. That covers three things:

- **The storage format** of a stack's SQLite database, defined in [`docs/spec/portability.md` § The portable format](./docs/spec/portability.md#the-portable-format). A change to it bumps the format version, `FORMAT_VERSION` in `packages/sqlite-shared/src/schema.ts`, and the same change ships a tested way to read a store in the previous storage format, so that `copyStack()` can carry it into a new one. An adapter refuses a store in another storage format with `FormatMismatchError`, so a bump without that reader leaves existing stores unreadable.
- **The schemas of system types** (`packages/core/src/stack/system-types.ts`) **and of Draft commons types** (`packages/commons`). Under an existing version they change only by additive evolution, as [`docs/spec/data-model.md` § Schema drift detection](./docs/spec/data-model.md#schema-drift-detection) defines it. Anything else is a new version with a migration. Proposed commons types are docs-only and may change freely; see [`docs/commons/README.md`](./docs/commons/README.md).
- **The sealed format**, defined in [`docs/spec/sealed.md` § The format](./docs/spec/sealed.md#the-format). `openContent()` in `packages/core/src/seal.ts` goes on reading content sealed under any earlier one: no migration can rewrite it, since only the key's holders can open it.

---

## Architecture conventions

**`Stack` is the invariant layer; adapters are storage engines.** Validation, `_config` protection, ID rules, migration policy, and permission logic live in `packages/core` so every adapter inherits them. An adapter that reimplements an invariant is a bug waiting to diverge. What an adapter does apply is conditions: core resolves them and hands them over as data — a query's `filter`, and a scoped query's [reach](./docs/spec/adapters.md#querying-within-a-reach), which carries the outcome of every permission rule and none of the rules — and the adapter matches them in its own query predicate, because filtering a page after `limit` would under-fill it. The `_config` exclusion is the same thing with a constant value: a condition every query carries.

**Validate where data enters; trust it inside.** Input is checked once, at the boundary it crosses: a public API call such as `defineType()` or `create()`, or a wire request a server decodes. Past that point the types are true, and code reads a stored Type or Record as its type says. Data an adapter returns is inside: a store that holds something core never wrote was edited by hand, and guarding for that in every reader costs more than it buys. Each guard for malformed stored data also forces a policy choice (does a missing list allow nothing? does an unknown kind sort as text?), and those choices drift apart between call sites. That holds for `adapter-api` too: the server behind it is held to the wire contract, which `@haverstack/conformance-fixtures` pins, the way a storage engine is held to the adapter contract.

**An object or array parameter takes `DeepReadonly<T>`.** At the app-facing API and the adapter contract, every such parameter is wrapped, whatever its type holds, so the rule is visible at a glance and an `as const` literal fits without a cast. `DeepReadonly<T>` is the only way to spell a readonly type, which lint enforces, and named shapes keep mutable lists. A callee that keeps what it was handed copies it with `copy()`, so accepting a readonly value never means sharing it. Each package pins the boundary with a `ReadonlyRejecters` type test. See [`docs/spec.md` § Readonly inputs](./docs/spec.md#readonly-inputs).

**Package naming declares the adapter contract**, per [`docs/spec/adapters.md`](./docs/spec/adapters.md):

| Prefix             | Implements           |
| ------------------ | -------------------- |
| `adapter-*`        | full `StackAdapter`  |
| `record-adapter-*` | `StackRecordAdapter` |
| `blob-adapter-*`   | `StackBlobAdapter`   |

**Optional adapter capabilities follow one pattern**: an optional interface method, checked for truthiness at the call site, with a described fallback when absent — never a boolean flag in `capabilities`. `combineAdapters()` forwards an optional method only when the underlying part actually implements it.

**Logic shared between SQLite-backed adapters goes in `@haverstack/sqlite-shared`**, an internal package. Keeping schema DDL, the cursor codec, and the CRUD logic in one place is what keeps engines from silently drifting and keeps a cursor minted by one decodable by another. Only genuinely engine-specific code (database construction, pragma setup, lifecycle) belongs in the adapter packages.

The package is `private` and **bundled into its consumers at build time** — `record-adapter-sqlite` builds with `tsup` and inlines it, so nothing installing that adapter from the registry resolves `@haverstack/sqlite-shared`. Two consequences when working here: adding an export to `sqlite-shared` does not expand any package's public API, and a new SQLite adapter reuses it by living in this repository rather than by installing it. Adding a `dependencies` entry on it would undo that — it belongs in `devDependencies`.

**Wire-format behavior is pinned by shared fixtures.** `@haverstack/conformance-fixtures` is pure data — no test framework, no adapter, no server. Two independent consumers exercise the same fixtures: `adapter-api`'s tests, and any server implementation. A change to the wire contract updates the fixtures, the spec, and the implementation together.

**Formats live in the spec, not in tooling.** Anything a person needs to recover their data can be decoded from the spec alone, without the tool that wrote it, as [`docs/spec/portability.md` § The portable format](./docs/spec/portability.md#the-portable-format) specifies for an export.

**Leaving never needs permission.** A stack's owner can take the whole stack, authorship and history included, to another host or their own machine without the current host's approval or help. [`docs/spec/portability.md` § Copying a stack](./docs/spec/portability.md#copying-a-stack) is the example: the owner copies a hosted stack out through `APIAdapter` with their own credentials, using the same `copyStack()` call as any other copy.

---

## Testing conventions

Tests use [Vitest](https://vitest.dev/) and live in each package's `tests/` directory.

`@haverstack/core/testing` exports the shared test doubles:

- **`MemoryAdapter`** — an in-memory `StackAdapter` implementing the full `RecordFilter` shape, so permission logic under test exercises real predicates rather than an adapter that quietly ignores filters. It declares `filter.content: 'path'`, as every local adapter must.
- **`IncapableMemoryAdapter`** — declares `filter.content: 'none'` and `filter.contentPresent: false`, simulating the one legitimate case (a wire adapter whose server declined content queries). Use it to exercise capability-gated fallback paths; don't reach for an override on `MemoryAdapter`.

Name tests after the behavior they pin, not the defect that prompted them. `'a grant beyond the first page (>50 _grant records) is still honored'` survives refactoring; `'regression for #50'` doesn't.

---

## Where things live

```
docs/
  spec.md                    # Design spec — overview and index
  spec/                      # Data model, identity, access control, unlisted records,
                             #   refusals & disclosure, versioning, journal, attachments,
                             #   events, adapters, wire format, change feed
  commons/                   # Schema Commons — shared, app-neutral record types
  guides/                    # Non-normative guides for people running or using stacks
packages/
  core/                      # Stack, ScopedStack, types, schema, validation, MemoryAdapter
                             #   Entry points: . | ./adapter | ./wire | ./did | ./seal | ./testing
  sqlite-shared/             # Internal: shared SQL logic, bundled into consumers, not published
  record-adapter-sqlite/     # Node native SQLite (node:sqlite), FTS5, WAL; NativeTokenStore
  record-adapter-do-sqlite/  # Cloudflare Durable Objects SQLite storage, FTS5
  blob-adapter-disk/         # Content-addressed blobs on disk
  blob-adapter-s3/           # Content-addressed blobs on S3 / S3-compatible stores
  adapter-local/             # Convenience: SQLite records + disk blobs
  adapter-api/               # HTTP client for stack servers
  adapter-conformance/       # Runnable conformance suite for adapter implementations
  wire-types/                # Wire serialization shapes and error mapping
  conformance-fixtures/      # Wire-format fixtures shared by client and server
  commons/                   # Schema Commons type constants + defineCommonsTypes()
  ucan/                      # UCAN 1.0 delegations: issue, decode, validate a chain
  keys/                      # Identity creation and recovery, SLIP-39 phrases, device key stores
```
