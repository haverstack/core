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
import { StackMigrationError, locatedError, newerThan, unbridgedRefusal } from '../errors.js';
import type { Migrating } from '../errors.js';
import type { BaseId, StackRecord, TypeId } from '../types/index.js';
import type { Migration } from '../type-handle.js';
import { composeOrigins, originsOf } from '../migration-fields.js';
import type { FieldOrigins } from '../migration-fields.js';
import type { DeepReadonly } from '../types/deep-readonly.js';

/**
 * Commit one registered migration of one record so that whatever stops it
 * reaches the caller located; carry() locates the step. Content no
 * registered migration produced is not run through here.
 * See docs/spec/data-model.md § Type migrations.
 */
export const locateMigration = async <T>(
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

/**
 * Where an entry point migrates a family: `target`, and `ceiling`, the
 * newest version of the family it reads. A collection aims at its handle;
 * every other entry point at MigrationRegistry.aim().
 */
export type Aim = { ceiling: TypeId; target: TypeId };

export class MigrationRegistry {
  private readonly steps = new Map<TypeId, Migration>();
  /**
   * Highest version this instance has defineType()'d, per baseId — what
   * this app process understands, as distinct from what exists in shared
   * storage. One of the two inputs to aim().
   */
  private readonly maxDefinedVersion = new Map<string, number>();
  /** Highest version a migration passed to this instance names, per baseId. */
  private readonly stepTop = new Map<string, number>();

  /**
   * Refuses anything the walkers below could not follow. Each TypeId has at
   * most one step out, so the graph is a set of chains, and a walk that
   * comes back to a TypeId it already passed is a cycle.
   */
  constructor(migrations: DeepReadonly<Migration[]>) {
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
      for (const { baseId, version } of [from, to]) {
        if (version > (this.stepTop.get(baseId) ?? 0)) this.stepTop.set(baseId, version);
      }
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
   * idempotent-no-op path too, since aim() depends on it.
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
   * Where `presentAt: 'latest'` and `migrateAll()` take `baseId`: the
   * family's top, the highest version this instance defines or a migration
   * names, and the end of the chain from it, which may leave the family.
   * See docs/spec/data-model.md § Type migrations.
   */
  aim(baseId: BaseId): Aim | undefined {
    const defined = this.maxDefinedVersion.get(baseId) ?? 0;
    const top = Math.max(defined, this.stepTop.get(baseId) ?? 0);
    if (top === 0) return undefined;
    let target = `${baseId}@${top}`;
    for (let step = this.steps.get(target); step; step = this.steps.get(target)) target = step.to;
    return { ceiling: `${baseId}@${top}`, target };
  }

  /**
   * Where a record at `typeId` stands against `aim`: at its target, past its
   * ceiling, or short of it with the path that carries it, or none.
   */
  standing(typeId: TypeId, aim: Aim): 'at-target' | 'newer' | 'unbridged' | Migration['migrate'] {
    if (typeId === aim.target) return 'at-target';
    if (parseTypeId(typeId)!.version > parseTypeId(aim.ceiling)!.version) return 'newer';
    return this.path(typeId, aim.target) ?? 'unbridged';
  }

  /**
   * `record` carried to `aim.target` in memory, locating a step that throws,
   * or where it stands instead. Each entry point refuses `'newer'` and
   * `'unbridged'` in its own words.
   */
  carry<R extends Migrating & Pick<StackRecord, 'content'>>(
    record: R,
    aim: Aim,
  ): R | 'newer' | 'unbridged' {
    const standing = this.standing(record.typeId, aim);
    if (standing === 'at-target') return record;
    if (typeof standing === 'string') return standing;
    try {
      return { ...record, typeId: aim.target, content: standing(record.content) };
    } catch (err) {
      throw locatedError(err, record, aim.target);
    }
  }

  /**
   * Apply the registered migration chain in memory, for presentAt:
   * 'latest'. Never writes back. A record past the family's top, or one no
   * migration carries to its target, is the stale-writer case and refused.
   */
  presentAtLatest(record: StackRecord): StackRecord {
    const aim = this.aim(parseTypeId(record.typeId)!.baseId);
    if (!aim) return record;
    const carried = this.carry(record, aim);
    const hint = 'Omit presentAt: "latest" to read the record as stored.';
    if (carried === 'unbridged') throw unbridgedRefusal(record, aim.target, hint);
    if (carried !== 'newer') return carried;
    // Nothing runs backwards, so a newer record is not a migration that failed.
    throw new StackMigrationError(
      `${newerThan(record, aim.ceiling)}, the latest this app instance knows: update the app, ` +
        `or pass it the missing migrations. ${hint}`,
    );
  }
}
