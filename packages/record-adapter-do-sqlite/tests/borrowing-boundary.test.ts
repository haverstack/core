import { describe, test, expectTypeOf } from 'vitest';
import type { Lenders } from '@haverstack/core/testing';
import type * as pkg from '../src/index.js';

type Instances = {
  [K in keyof typeof pkg]: (typeof pkg)[K] extends abstract new (...args: never) => infer R
    ? R
    : never;
};

// See docs/spec.md § Owned and borrowed lists.
describe('every boundary parameter borrows', () => {
  test('every exported function, and every method of an exported class', () => {
    expectTypeOf<Lenders<typeof pkg>>().toEqualTypeOf<never>();
    expectTypeOf<
      { [K in keyof Instances]: Lenders<Instances[K]> }[keyof Instances]
    >().toEqualTypeOf<never>();
  });
});
