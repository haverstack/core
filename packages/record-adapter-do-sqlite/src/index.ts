/**
 * Haverstack — Durable Object SQLite Record Adapter
 * -------------------------------------------------------
 * Implements StackRecordAdapter over a Cloudflare Durable Object's SQLite
 * storage (ctx.storage.sql). Full-text search uses FTS5, same as
 * record-adapter-sqlite — DO's SQLite build ships it.
 *
 * Ownership and durability come from the platform, not from anything this
 * class does: a Durable Object id maps to exactly one running instance,
 * so there is no separate lock file the way record-adapter-sqlite needs
 * one for real files (see docs/spec/adapters.md § Concurrency & storage
 * ownership) — the DO *is* the lock. There is likewise no persist/flush
 * step: every write through ctx.storage.sql is durable by the time the
 * call returns, so flush()/close() are no-ops kept only to satisfy the
 * optional StackRecordAdapter methods.
 *
 * This class itself is a thin binding: the one piece of genuinely
 * engine-specific wiring — SqlExecutor.transaction() reaching
 * ctx.storage.transactionSync() instead of raw SQL BEGIN/COMMIT/ROLLBACK,
 * which DO SQLite rejects outright — lives in executor.ts. Everything
 * above storage comes from @haverstack/sqlite-shared's
 * SharedSqlRecordAdapter, exactly as it does for record-adapter-sqlite.
 */

import { openStore, SharedSqlRecordAdapter } from '@haverstack/sqlite-shared/record';
import type { ConfigContent, DeepReadonly } from '@haverstack/core';
import type { StoreSeed } from '@haverstack/core/adapter';
import { DurableObjectSqliteExecutor } from './executor.js';

declare module '@haverstack/core' {
  interface Opaques {
    durableObjectStorage: DurableObjectStorage;
  }
}

// -------------------------------------------------------
// Types
// -------------------------------------------------------

export type DoSQLiteRecordAdapterOpenOptions =
  | {
      /**
       * Entity ID of the stack owner. A plain string is checked against an
       * existing config record (mismatch throws OwnerMismatchError); a lazy
       * provider is called only when the DO's storage has none yet.
       */
      ownerEntityId: string | (() => string | Promise<string>);
      seed?: never;
    }
  | {
      /**
       * The `_config` record and history new storage is created holding: a
       * copy's source's. Storage that already holds a store refuses it.
       */
      seed: StoreSeed;
      ownerEntityId?: never;
    };

// -------------------------------------------------------
// DoSQLiteRecordAdapter
// -------------------------------------------------------

export class DoSQLiteRecordAdapter extends SharedSqlRecordAdapter {
  private constructor(exec: DurableObjectSqliteExecutor, config: ConfigContent) {
    super(exec, config);
  }

  /**
   * Open the adapter for a DO instance, creating its storage on first use.
   * A DO id either already has a config record (reattach) or it doesn't
   * (first call — opts.ownerEntityId becomes the config), so there
   * is no `create` option. A new store's tables are written in the same
   * transaction as its config record, so storage holds a whole store or none.
   *
   * DO SQLite manages its own durability and rejects PRAGMA journal_mode
   * outright ("not authorized") — verified against the real runtime, not
   * assumed — hence `wal: false`, unlike record-adapter-sqlite.
   */
  static async open(
    storage: DurableObjectStorage,
    opts: DeepReadonly<DoSQLiteRecordAdapterOpenOptions>,
  ): Promise<DoSQLiteRecordAdapter> {
    const exec = new DurableObjectSqliteExecutor(storage);
    const config = await openStore(exec, {
      ...opts,
      mode: 'ifMissing',
      where: 'the Durable Object storage',
      wal: false,
    });
    return new DoSQLiteRecordAdapter(exec, config);
  }

  // -------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------

  /** No-op: every write through ctx.storage.sql is already durable. */
  async flush(): Promise<void> {}

  /** No-op: no lock file, no connection to release — the DO's own lifecycle governs storage. */
  async close(): Promise<void> {}
}

export { DurableObjectSqliteExecutor } from './executor.js';
