/**
 * Taking ownership of a borrowed value.
 */

import type { DeepReadonly } from './types/index.js';

const isPlainObject = (value: object): boolean => {
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
};

const copy = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(copy);
  if (typeof value !== 'object' || value === null || !isPlainObject(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copy(v)]));
};

/**
 * A deep copy of `value`, owned by the caller: what a lender later does to
 * its own lists never reaches what is kept. Arrays and plain objects are
 * copied; anything else is kept as it is, which is where `DeepReadonly`
 * stops too (see `Opaque`). `T` is named at each call, since it cannot be
 * inferred back through `DeepReadonly<T>`.
 */
export const own = <T>(value: DeepReadonly<T>): T => copy(value) as T;
