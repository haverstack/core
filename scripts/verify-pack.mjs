/**
 * Pre-publish verification.
 *
 * Packs every publishable workspace package, installs the tarballs into a
 * throwaway project OUTSIDE the workspace, and imports each entry point.
 * This catches the three failure modes that a green `pnpm build` cannot:
 *
 *   1. A subpath `exports` map that resolves in the workspace but not from
 *      a published tarball (`files` missing an emitted entry, a stale path).
 *   2. A dependency that resolves via the pnpm workspace link but is not
 *      actually declared — most importantly @haverstack/sqlite-shared,
 *      which is private and must be bundled into record-adapter-sqlite
 *      rather than installed.
 *   3. A package without a README, whose npm page is blank. `pnpm publish`
 *      sends README.md to the registry as metadata without copying it into
 *      the packed package.json, so the tarball's README.md is what to check.
 *
 * Runs as part of `pnpm run release`, before `changeset publish`. Exits
 * non-zero on the first failure.
 */

import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const packagesDir = join(repoRoot, 'packages');

/**
 * Entry points to import, and a symbol each must export.
 *
 * @haverstack/record-adapter-do-sqlite is deliberately absent: it's a real
 * publishable package (still packed and installed into the throwaway
 * consumer below, so a missing `files` entry or an accidentally-unbundled
 * @haverstack/sqlite-shared would still be caught), but its entry point
 * imports ambient Durable Object globals that only exist inside the
 * Workers runtime — `node -e "import(...)"` here would fail on that, not
 * on anything wrong with the package. Its own vitest suite runs against
 * the real Workers runtime (@cloudflare/vitest-pool-workers) instead.
 */
const EXPECTATIONS = {
  '@haverstack/core': [
    ['.', ['Stack', 'ScopedStack', 'StackError', 'SYSTEM_TYPES']],
    ['/did', ['generateDidKeypair', 'verifyDidSignature', 'isValidDid']],
    [
      '/wire',
      ['buildAuthChallengePayload', 'verifyAuthChallenge', 'resolveAttachmentDownloadContentType'],
    ],
    ['/adapter', ['combineAdapters', 'assertQueryCapabilities']],
    ['/testing', ['MemoryAdapter']],
  ],
  '@haverstack/wire-types': [['.', ['serializeRecord', 'serializeError', 'WIRE_PROTOCOL_VERSION']]],
  '@haverstack/blob-adapter-disk': [['.', ['DiskBlobAdapter']]],
  '@haverstack/blob-adapter-s3': [['.', ['S3BlobAdapter']]],
  '@haverstack/record-adapter-sqlite': [['.', ['NativeSQLiteRecordAdapter', 'NativeTokenStore']]],
  '@haverstack/adapter-local': [['.', ['LocalAdapter']]],
  '@haverstack/adapter-api': [['.', ['APIAdapter']]],
  '@haverstack/commons': [['.', ['NOTE', 'defineCommonsTypes']]],
  '@haverstack/conformance-fixtures': [['.', ['discoveryFixtures', 'allConformanceFixtures']]],
  '@haverstack/keys': [
    ['.', ['createIdentity', 'recoverIdentity', 'toRecoveryPhrases', 'fromRecoveryPhrases']],
    ['/store', ['credentialFromStore', 'IndexedDBKeyStore', 'KeyStoreError']],
    ['/node', ['FileKeyStore']],
  ],
  '@haverstack/ucan': [['.', ['issueDelegation', 'decodeDelegation', 'validateChain']]],
};

/** Packages that must NOT appear in the installed tree at all. */
const MUST_NOT_INSTALL = ['@haverstack/sqlite-shared'];

const log = (msg) => process.stdout.write(`${msg}\n`);
const fail = (msg) => {
  process.stderr.write(`\n  FAIL  ${msg}\n`);
  process.exitCode = 1;
};

// -- collect publishable packages ------------------------------------------

const publishable = [];
for (const dir of readdirSync(packagesDir)) {
  const manifestPath = join(packagesDir, dir, 'package.json');
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch {
    continue;
  }
  if (manifest.private) {
    log(`  skip (private)  ${manifest.name}`);
    continue;
  }
  publishable.push({ dir, name: manifest.name, version: manifest.version });
}

log(`\nPacking ${publishable.length} publishable packages...`);

// -- pack ------------------------------------------------------------------

const work = mkdtempSync(join(tmpdir(), 'haverstack-verify-'));
const tarballDir = join(work, 'tarballs');
mkdirSync(tarballDir);

const tarballs = {};
for (const pkg of publishable) {
  execFileSync('pnpm', ['--filter', pkg.name, 'pack', '--pack-destination', tarballDir], {
    cwd: repoRoot,
    stdio: 'pipe',
  });
  const produced = readdirSync(tarballDir).find(
    (f) => f.endsWith('.tgz') && !Object.values(tarballs).some((t) => t.endsWith(f)),
  );
  if (!produced) {
    fail(`no tarball produced for ${pkg.name}`);
    continue;
  }
  tarballs[pkg.name] = join(tarballDir, produced);
  log(`  packed  ${pkg.name}@${pkg.version}`);
}

// -- assert every tarball ships a README -----------------------------------

log('\nChecking READMEs...');
for (const [name, tarball] of Object.entries(tarballs)) {
  let readme = '';
  try {
    readme = execFileSync('tar', ['-xzOf', tarball, 'package/README.md'], {
      encoding: 'utf8',
      stdio: 'pipe',
    });
  } catch {
    // tar exits non-zero when the entry is absent; reported as missing below.
  }
  if (readme.trim()) log(`  ok  ${name}`);
  else fail(`${name} has a missing or empty README.md, so its npm page would be blank`);
}

// -- install into a throwaway project outside the workspace ----------------

const consumer = join(work, 'consumer');
mkdirSync(consumer);

// `overrides` forces the internal @haverstack/* dependencies of each tarball
// to resolve to the sibling tarball rather than the public registry, which
// has no build of these versions yet.
const overrides = Object.fromEntries(
  Object.entries(tarballs).map(([name, file]) => [name, `file:${file}`]),
);

writeFileSync(
  join(consumer, 'package.json'),
  JSON.stringify(
    { name: 'verify-consumer', private: true, type: 'module', dependencies: overrides, overrides },
    null,
    2,
  ),
);

log('\nInstalling tarballs into a clean project outside the workspace...');
try {
  execFileSync('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'], {
    cwd: consumer,
    stdio: 'pipe',
  });
} catch (err) {
  fail(`npm install failed:\n${err.stdout?.toString() ?? ''}${err.stderr?.toString() ?? ''}`);
  log(`\nLeft for inspection: ${work}`);
  process.exit(1);
}

// -- assert forbidden packages are absent ----------------------------------

log('\nChecking bundled-not-installed packages...');
for (const name of MUST_NOT_INSTALL) {
  const path = join(consumer, 'node_modules', ...name.split('/'));
  let present = true;
  try {
    readFileSync(join(path, 'package.json'));
  } catch {
    present = false;
  }
  if (present) fail(`${name} is private and must be bundled, but it was installed`);
  else log(`  absent (correct)  ${name}`);
}

// -- assert no shipped .d.ts names a bundled-only package ------------------

/**
 * Bundling a private package into the JS is only half the job: a `.d.ts`
 * that still says `import ... from '@haverstack/sqlite-shared'` points a
 * consumer's typechecker at a package npm will never install, and nothing
 * above catches it — the runtime import probes succeed either way.
 */
const declarationsUnder = (dir) => {
  const found = [];
  const walk = (path) => {
    for (const entry of readdirSync(path)) {
      const child = join(path, entry);
      if (statSync(child).isDirectory()) walk(child);
      else if (entry.endsWith('.d.ts')) found.push(child);
    }
  };
  walk(dir);
  return found;
};

log('\nChecking shipped declarations for bundled-only imports...');
for (const name of Object.keys(tarballs)) {
  const dist = join(consumer, 'node_modules', ...name.split('/'), 'dist');
  let files;
  try {
    files = declarationsUnder(dist);
  } catch {
    continue;
  }
  const leaking = files.filter((file) => {
    const source = readFileSync(file, 'utf8');
    return MUST_NOT_INSTALL.some((forbidden) => source.includes(`'${forbidden}`));
  });
  if (leaking.length) {
    fail(
      `${name} ships declarations importing a bundled-only package: ` +
        leaking.map((file) => file.slice(dist.length + 1)).join(', '),
    );
  } else {
    log(`  clean  ${name}`);
  }
}

// -- import every entry point ----------------------------------------------

log('\nImporting entry points...');
for (const [name, entries] of Object.entries(EXPECTATIONS)) {
  for (const [subpath, symbols] of entries) {
    const specifier = subpath === '.' ? name : `${name}${subpath}`;
    const probe = join(consumer, 'probe.mjs');
    writeFileSync(
      probe,
      `import * as m from ${JSON.stringify(specifier)};\n` +
        `const missing = ${JSON.stringify(symbols)}.filter((s) => !(s in m));\n` +
        `if (missing.length) { console.error('missing: ' + missing.join(', ')); process.exit(1); }\n`,
    );
    try {
      execFileSync(process.execPath, [probe], { cwd: consumer, stdio: 'pipe' });
      log(`  ok  ${specifier}`);
    } catch (err) {
      const out = `${err.stdout?.toString() ?? ''}${err.stderr?.toString() ?? ''}`.trim();
      fail(`${specifier} — ${out.split('\n')[0] || 'import threw'}`);
    }
  }
}

// -- report ----------------------------------------------------------------

if (process.exitCode) {
  log(`\nLeft for inspection: ${work}`);
  log('\nVerification FAILED — do not publish.\n');
} else {
  rmSync(work, { recursive: true, force: true });
  log('\nAll entry points resolve from packed tarballs. Safe to publish.\n');
}
