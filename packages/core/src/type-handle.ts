/**
 * Stack — Type handles
 * -------------------------------------------------------
 * A Type's schema written once as a literal, from which the compiler derives
 * the content type: `ContentOf` for a create, `StoredContentOf` for a read.
 * A handle is a plain value, so `StackClient`
 * code can use it wherever it has no `defineType()` result.
 *
 * The derived types layer over runtime validation, which stays the guarantee.
 * A handle reaches records through `client.collection(handle)`; see
 * collection.ts and docs/spec/data-model.md § Type handles.
 */

import { StackBadRequestError, StackMigrationError } from './errors.js';
import { lineageProblem, parseTypeId } from './schema.js';
import type { BaseId, TypeId, TypeSchema, DeepReadonly } from './types/index.js';
import { applyFields, fieldOrigins, migrationBuilder, recordOrigins } from './migration-fields.js';
import type { DeclaredFields, MigrationBuilder } from './migration-fields.js';

// -------------------------------------------------------
// Derived types
// -------------------------------------------------------

type IsRequired<D> = D extends { readonly required: true } ? true : false;

type Simplify<T> = { [K in keyof T]: T[K] } & {};

/**
 * A string an enum's `values` do not list. An enum may widen in place, so a
 * read can meet one; `string & {}` keeps the listed values as completions.
 * See docs/spec/data-model.md § Type handles.
 */
export type UnlistedValue = string & {};

/** A field's value as a write supplies it: an enum's listed values. */
type ValueOf<D> = D extends { readonly kind: 'enum'; readonly values: readonly (infer E)[] }
  ? E
  : D extends { readonly kind: 'string' | 'text' | 'date' | 'record-ref' | 'file-ref' }
    ? string
    : D extends { readonly kind: 'number' }
      ? number
      : D extends { readonly kind: 'boolean' }
        ? boolean
        : D extends { readonly kind: 'array'; readonly open: true }
          ? unknown[]
          : D extends { readonly kind: 'array'; readonly items: infer I }
            ? ValueOf<I>[]
            : D extends { readonly kind: 'object'; readonly open: true }
              ? Record<string, unknown>
              : D extends { readonly kind: 'object'; readonly properties: infer P }
                ? ContentAs<P>
                : never;

// A schema with no known fields, as a handle typed only by the constraint
// has, describes any content: answering that directly keeps the recursion
// through `object` fields finite.
type ContentAs<S> = string extends keyof S
  ? Record<string, unknown>
  : Simplify<
      {
        -readonly [K in keyof S as IsRequired<S[K]> extends true ? K : never]: ValueOf<S[K]>;
      } & {
        -readonly [K in keyof S as IsRequired<S[K]> extends true ? never : K]?: ValueOf<S[K]>;
      }
    >;

/**
 * The content a schema describes, as a write supplies it: a required field
 * is present, and any other may be absent. A call borrows it as
 * `DeepReadonly<ContentOf<S>>`. See docs/spec/data-model.md § Type handles.
 */
export type ContentOf<S extends DeepReadonly<TypeSchema>> = ContentAs<S>;

/**
 * Content `C` as a read returns it: an enum may hold a value the handle
 * does not list, since an enum can widen in place.
 * Never flattens `C`, so an app that names its content with an `interface`
 * keeps that name. See docs/spec.md § Owned and borrowed lists.
 */
export type StoredContent<C> = C extends string
  ? string extends C
    ? C
    : C | UnlistedValue
  : C extends readonly (infer I)[]
    ? StoredContent<I>[]
    : C extends object
      ? { [K in keyof C]: StoredContent<C[K]> }
      : C;

/** `ContentOf`, as a read returns it. */
export type StoredContentOf<S extends DeepReadonly<TypeSchema>> = StoredContent<ContentOf<S>>;

// -------------------------------------------------------
// The handle
// -------------------------------------------------------

/**
 * One version of one Type: what `defineType()` takes, plus the family. Plain
 * data, so a manifest can carry it as written. See docs/spec/data-model.md
 * § Type handles.
 */
export type TypeHandle<S extends DeepReadonly<TypeSchema> = DeepReadonly<TypeSchema>> = {
  id: TypeId;
  baseId: BaseId;
  name: string;
  schema: S;
  migratesFrom?: TypeId;
};

/**
 * Name a Type, its display name, its schema and the version it migrates
 * from in one literal. Pass the result to `defineType()`, a manifest's
 * `types` and `StackClient.collection()`. A handle names exactly
 * one version: `Book.baseId` is the argument a call about the whole family
 * takes.
 */
export const typeHandle = <const S extends DeepReadonly<TypeSchema>>({
  id,
  name,
  schema,
  migratesFrom,
}: {
  id: TypeId;
  name: string;
  schema: S;
  migratesFrom?: TypeHandle | TypeId;
}): DeepReadonly<TypeHandle<S>> => {
  const parsed = parseTypeId(id);
  if (!parsed) {
    throw new StackBadRequestError(
      `Invalid TypeId format: "${id}". Expected "namespace/name@version", e.g. "com.example.myapp/note@1".`,
    );
  }
  const from =
    typeof migratesFrom === 'object' && migratesFrom !== null ? migratesFrom.id : migratesFrom;
  const problem = lineageProblem(id, from);
  if (problem) throw new StackBadRequestError(problem);
  return {
    id,
    baseId: parsed.baseId,
    name,
    // `S` is readonly already; the compiler cannot see that of a generic.
    schema: schema as DeepReadonly<S>,
    ...(from !== undefined && { migratesFrom: from }),
  };
};

// -------------------------------------------------------
// Migrations
// -------------------------------------------------------

/**
 * A step from one version of a type to another, passed to `Stack.open()`
 * and typed on both versions' content. `migrate` is a method so a typed
 * migration fits a list of untyped ones. See docs/spec/data-model.md
 * § Type migrations.
 */
export type Migration<From = Record<string, unknown>, To = Record<string, unknown>> = {
  from: TypeId;
  to: TypeId;
  migrate(content: DeepReadonly<From>): To;
};

/**
 * Build the migration from `from` to `to` out of the fields `declare`
 * returns from a builder typed by both handles. The declaration is checked
 * against both schemas here, so a field the target would refuse fails
 * before any record is written. Within a family, `to` must name `from` as
 * its `migratesFrom`. See docs/spec/data-model.md § Migration fields.
 */
export const migration = <F extends DeepReadonly<TypeSchema>, T extends DeepReadonly<TypeSchema>>(
  from: TypeHandle<F>,
  to: TypeHandle<T>,
  declare: (
    builder: MigrationBuilder<StoredContentOf<F>, ContentOf<F>, ContentOf<T>>,
  ) => DeclaredFields,
): Migration<StoredContentOf<F>, StoredContentOf<T>> => {
  const refuse = (problem: string) =>
    new StackMigrationError(`Cannot migrate "${from.id}" to "${to.id}": ${problem}.`);
  if (to.baseId === from.baseId && to.migratesFrom !== from.id) {
    throw refuse(
      `"${to.id}" migrates from ${to.migratesFrom ? `"${to.migratesFrom}"` : 'nothing'}`,
    );
  }
  const fields = declare(
    migrationBuilder as unknown as MigrationBuilder<StoredContentOf<F>, ContentOf<F>, ContentOf<T>>,
  );
  const origins = fieldOrigins(fields, from.schema, to.schema);
  if (typeof origins === 'string') throw refuse(origins);
  const migrate = (content: DeepReadonly<Record<string, unknown>>) => applyFields(origins, content);
  recordOrigins(migrate, origins);
  return { from: from.id, to: to.id, migrate } as unknown as Migration<
    StoredContentOf<F>,
    StoredContentOf<T>
  >;
};
