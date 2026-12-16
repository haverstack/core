import { describe, test, expectTypeOf } from 'vitest';
import type { ModuleLenders } from '@haverstack/core/testing';
import type * as pkg from '../src/index.js';

// See docs/spec.md § Owned and borrowed lists.
describe('every boundary parameter borrows', () => {
  test('everything the package exports', () => {
    expectTypeOf<ModuleLenders<typeof pkg>>().toEqualTypeOf<never>();
  });
});
