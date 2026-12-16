/**
 * The form a call takes a value in when it only reads it.
 */

/**
 * `T` with every array and object member readonly, at every depth, so a
 * value written `as const` is accepted. Tuples keep their positions;
 * functions, dates and byte arrays pass through. See docs/spec.md
 * § Readonly inputs.
 */
export type DeepReadonly<T> = T extends ((...args: never) => unknown) | Date | Uint8Array
  ? T
  : T extends readonly (infer E)[]
    ? number extends T['length']
      ? readonly DeepReadonly<E>[]
      : { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T extends object
      ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
      : T;
