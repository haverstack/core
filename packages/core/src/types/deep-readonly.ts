/**
 * The two forms of a data shape: as a call reads it, and as a copy its
 * receiver owns. One module, so the two agree on where data ends.
 * See docs/spec.md § Readonly inputs.
 */

/** The data values that are neither objects to recurse into nor lists. */
type Leaf = Date | Uint8Array;

/**
 * `T` with every array and object member readonly, at every depth, so a
 * value written `as const` is accepted. Tuples keep their positions;
 * leaves and functions pass through, a function being what a call invokes
 * rather than reads.
 */
export type DeepReadonly<T> = T extends Leaf | ((...args: never) => unknown)
  ? T
  : T extends readonly (infer E)[]
    ? number extends T['length']
      ? readonly DeepReadonly<E>[]
      : { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T extends object
      ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
      : T;

/**
 * `T` with `readonly` removed at every depth: the type of a copy the
 * receiver owns. A function is `never`, since no copy can hold one.
 */
export type Owned<T> = T extends Leaf
  ? T
  : T extends (...args: never) => unknown
    ? never
    : T extends readonly (infer E)[]
      ? number extends T['length']
        ? Owned<E>[]
        : { -readonly [K in keyof T]: Owned<T[K]> }
      : T extends object
        ? { -readonly [K in keyof T]: Owned<T[K]> }
        : T;
