/**
 * Copies of data a callee keeps
 * -------------------------------------------------------
 * A callee that keeps a value it was handed past the call, or hands one
 * back as its own, copies it, so neither side's later changes reach the
 * other. See docs/spec.md § Readonly inputs.
 */

import type { Owned } from './types/deep-readonly.js';

/** A deep copy the receiver owns, of plain data: objects, arrays, dates and bytes. */
export const copy = <T>(value: T): Owned<T> => structuredClone(value) as Owned<T>;
