/**
 * Copies across a store's edge
 * -------------------------------------------------------
 * Whatever holds stored data — an adapter, or Stack's cache of the Types an
 * adapter holds — shares no object with its caller, so neither side's later
 * changes reach the other. See docs/spec.md § Readonly inputs.
 */

/** `T` with `readonly` removed at every depth: the type of a copy the receiver owns. */
export type Owned<T> = T extends ((...args: never) => unknown) | Date | Uint8Array
  ? T
  : T extends readonly (infer E)[]
    ? number extends T['length']
      ? Owned<E>[]
      : { -readonly [K in keyof T]: Owned<T[K]> }
    : T extends object
      ? { -readonly [K in keyof T]: Owned<T[K]> }
      : T;

/** A deep copy the receiver owns, of plain data: objects, arrays, dates and bytes. */
export const copy = <T>(value: T): Owned<T> => structuredClone(value) as Owned<T>;
