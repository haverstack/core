/**
 * The written form of a stored shape.
 */

/**
 * `T` as a write supplies it: every array readonly, at every depth, so a
 * literal written `as const` is accepted. A shape both written and stored
 * is defined once, as stored, and its input is `Written<T>`; every stored
 * value is assignable to it. Functions are left as they are.
 * See docs/spec.md § Written and stored shapes.
 */
export type Written<T> = T extends (...args: never) => unknown
  ? T
  : T extends readonly (infer E)[]
    ? readonly Written<E>[]
    : T extends object
      ? { [K in keyof T]: Written<T[K]> }
      : T;
