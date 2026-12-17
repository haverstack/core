/**
 * Copies across a store's edge
 * -------------------------------------------------------
 * A store — an adapter, or Stack's cache of the Types an adapter holds —
 * shares no object with its caller, so neither side's later changes reach
 * the other. See docs/spec/adapters.md § A store copies what crosses it.
 */

import type { DeepReadonly } from './types/index.js';

/** A deep copy the receiver owns. Name `T`: it can't be inferred back through DeepReadonly. */
export const copy = <T>(value: DeepReadonly<T>): T => structuredClone(value) as T;
