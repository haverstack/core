/**
 * Migration registry
 * -------------------------------------------------------
 * The migrations a Stack was opened with, and what this app process
 * understands of each type family. Answers two questions for the Stack:
 * which chain carries a record from one TypeId to another (for
 * migrateAll() and a collection's in-memory reads), and how a stored
 * record reads at `presentAt: 'latest'` — never written back. See
 * docs/spec/data-model.md § Type migrations.
 */

import { parseTypeId } from '../schema.js';
import { StackMigrationError, locatedError, newerThan, unbridged } from '../errors.js';
import type { Migrating } from '../errors.js';
import type { BaseId, StackRecord, TypeId } from '../types/index.js';
import type { Migration } from '../type-handle.js';
import { composeOrigins, originsOf } from '../migration-fields.js';
import type { FieldOrigins } from '../migration-fields.js';

/**
 * Run one registered migration of one record — its step, its commit, or
 * both — so that whatever stops it reaches the caller located. Content no
 * registered migration produced is not run through here.
 * See docs/spec/data-model.md § Type migrations.
 */
export const locateMigration = <T>(record: Migrating, toId: TypeId, run: () => T): T => {
  try {
    return run();
  } catch (err) {
    throw locatedError(err, record, toId);
  }
};

/** locateMigration() for a migration that commits. */
export const locateMigrationAsync = async <T>(
  record: Migrating,
  toId: TypeId,
  run: () => Promise<T>,
): Promise<T> => {
  try {
    return await run();
  } catch (err) {
    throw locatedError(err, record, toId);
  }
};

export class MigrationRegistry {
  private readonly steps = new Map<TypeId, Migration>();
  /**
   * Highest version this instance has defineType()'d, per baseId — what
   * this app process understands, as distinct from what exists in shared
   * storage. One of the two inputs to top().
   */
  private readonly maxDefinedVersion = new Map<string, number>();

  /**
   * Refuses anything the walkers below could not follow. Each TypeId has at
   * most one step out, so the graph is a set of chains, and a walk that
   * comes back to a TypeId it already passed is a cycle.
   */
  constructor(migrations: readonly Migration[]) {
    for (const m of migrations) {
      const from = parseTypeId(m.from);
      const to = parseTypeId(m.to);
      if (!from || !to) {
        throw new StackMigrationError(
          `Migration "${m.from}" → "${m.to}" must name two versioned TypeIds.`,
        );
      }
      if (from.baseId === to.baseId && to.version <= from.version) {
        throw new StackMigrationError(
          `Migration "${m.from}" → "${m.to}" must go to a later version of its family.`,
        );
      }
      if (this.steps.has(m.from)) {
        throw new StackMigrationError(`More than one migration from "${m.from}" was passed.`);
      }
      this.steps.set(m.from, m);
    }
    const acyclic = new Set<TypeId>();
    for (const start of this.steps.keys()) {
      const walked = new Set<TypeId>();
      for (let at: TypeId | undefined = start; at && !acyclic.has(at); ) {
        if (walked.has(at)) {
          throw new StackMigrationError(`The migrations passed form a cycle through "${at}".`);
        }
        walked.add(at);
        at = this.steps.get(at)?.to;
      }
      for (const id of walked) acyclic.add(id);
    }
  }

  /**
   * Record that this instance has defined `version` of `baseId` — on the
   * idempotent-no-op path too, since top() depends on it.
   */
  noteDefined(baseId: string, version: number): void {
    const priorMax = this.maxDefinedVersion.get(baseId) ?? 0;
    if (version > priorMax) this.maxDefinedVersion.set(baseId, version);
  }

  /**
   * Find and compose a migration path from one TypeId to another.
   * Returns null if no path exists.
   */
  path(fromId: TypeId, toId: TypeId): Migration['migrate'] | null {
    if (fromId === toId) return (content) => content;

    const steps: Migration[] = [];
    let current = fromId;

    while (current !== toId) {
      const step = this.steps.get(current);
      if (!step) return null;
      steps.push(step);
      current = step.to;
    }

    return (content) => steps.reduce((c, step) => step.migrate(c), content);
  }

  /**
   * What each of `toId`'s top-level fields is in terms of `fromId`'s,
   * composed along the path between them. Null when there is no path, or
   * when a step on it was not built by `migration()` and so declares
   * nothing. See docs/spec/data-model.md § Content queries across versions.
   */
  origins(fromId: TypeId, toId: TypeId): FieldOrigins | null {
    let composed: FieldOrigins | null = null;
    for (let current = fromId; current !== toId; ) {
      const step = this.steps.get(current);
      const origins = step && originsOf(step);
      if (!origins) return null;
      composed = composed ? composeOrigins(composed, origins) : origins;
      current = step.to;
    }
    return composed;
  }

  /**
   * The highest version of `baseId` this instance knows: one it defines,
   * or one a migration passed to it names. Undefined when it knows none.
   */
  top(baseId: BaseId): TypeId | undefined {
    let max = this.maxDefinedVersion.get(baseId);
    for (const m of this.steps.values()) {
      for (const parsed of [parseTypeId(m.from), parseTypeId(m.to)]) {
        if (parsed?.baseId === baseId && (max === undefined || parsed.version > max)) {
          max = parsed.version;
        }
      }
    }
    return max === undefined ? undefined : `${baseId}@${max}`;
  }

  /**
   * Where every record of `baseId` is migrated to, by every entry point:
   * the end of the chain from the family's top, which may leave the family.
   * See docs/spec/data-model.md § Type migrations.
   */
  target(baseId: BaseId): TypeId | undefined {
    let current = this.top(baseId);
    for (let step = current && this.steps.get(current); step; step = this.steps.get(current!)) {
      current = step.to;
    }
    return current;
  }

  /**
   * Apply the registered migration chain in memory, for presentAt:
   * 'latest'. Never writes back. A record past the family's top, or one no
   * migration carries to its target, is the stale-writer case and refused.
   */
  presentAtLatest(record: StackRecord): StackRecord {
    const parsed = parseTypeId(record.typeId);
    const top = parsed && this.top(parsed.baseId);
    const target = parsed && this.target(parsed.baseId);
    if (!parsed || !top || !target || target === record.typeId) return record;

    const hint = 'Omit presentAt: "latest" to read the record as stored.';
    if (parsed.version > parseTypeId(top)!.version) {
      // Nothing runs backwards, so a newer record is not a migration that failed.
      throw new StackMigrationError(
        `${newerThan(record, top)}, the latest this app instance knows: update the app, or ` +
          `pass it the missing migrations. ${hint}`,
      );
    }
    const migrateFn = this.path(record.typeId, target);
    if (!migrateFn) throw new StackMigrationError(`${unbridged(record, target)}. ${hint}`);
    const content = locateMigration(record, target, () => migrateFn(record.content));
    return { ...record, typeId: target, content };
  }
}
