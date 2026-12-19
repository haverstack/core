/**
 * Copies of data a callee keeps
 * -------------------------------------------------------
 * A callee that keeps a value it was handed past the call, or hands one
 * back as its own, copies it, so neither side's later changes reach the
 * other. See docs/spec.md § Readonly inputs.
 */

import type { Owned } from './types/deep-readonly.js';

/**
 * A deep copy the receiver owns. It recurses where `DeepReadonly` does —
 * arrays and plain objects — copies dates and byte arrays, and keeps a
 * function, which is invoked rather than read, as it is.
 */
export const copy = <T>(value: T): Owned<T> => copyValue(value) as Owned<T>;

const copyValue = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(copyValue);
  if (value instanceof Date) return new Date(value);
  if (value instanceof Uint8Array) return value.slice();
  if (typeof value !== 'object' || value === null) return value;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) out[key] = copyValue(v);
  return out;
};
