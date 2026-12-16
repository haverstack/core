/**
 * Taking ownership of a borrowed value.
 */

import type { DeepReadonly } from './types/index.js';

/**
 * A deep copy of `value`, owned by the caller: what a lender later does to
 * its own lists never reaches what is kept. Data only, as `structuredClone`
 * copies it: a function throws. `T` is named at each call, since it cannot
 * be inferred back through `DeepReadonly<T>`. See docs/spec.md § Owned and
 * borrowed lists.
 */
export const own = <T>(value: DeepReadonly<T>): T => structuredClone(value) as T;
