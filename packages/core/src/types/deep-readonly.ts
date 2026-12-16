/**
 * A shape as a holder that does not own it sees it.
 */

import type { Opaques } from '../index.js';

/** A value `Opaques` names. See docs/spec.md § Owned and borrowed lists. */
export type Opaque = Opaques[keyof Opaques];

/**
 * `T` with every array and object member readonly, at every depth, up to
 * an `Opaque` value. Tuples keep their positions.
 * See docs/spec.md § Owned and borrowed lists.
 */
export type DeepReadonly<T> = T extends Opaque
  ? T
  : T extends readonly (infer E)[]
    ? number extends T['length']
      ? readonly DeepReadonly<E>[]
      : { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T extends object
      ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
      : T;
