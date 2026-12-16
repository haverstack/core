/**
 * A shape as a holder that does not own it sees it.
 */

/**
 * `T` with every array and object member readonly, at every depth. A
 * parameter that takes a named shape takes it as `DeepReadonly<T>`, so a
 * literal written `as const` is accepted and every owned value is too.
 * Tuples keep their positions; functions, dates, byte arrays and keys pass
 * through.
 * See docs/spec.md § Owned and borrowed lists.
 */
export type DeepReadonly<T> = T extends
  | ((...args: never) => unknown)
  | Date
  | Uint8Array
  | CryptoKey
  ? T
  : T extends readonly (infer E)[]
    ? number extends T['length']
      ? readonly DeepReadonly<E>[]
      : { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T extends object
      ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
      : T;
