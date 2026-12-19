import { describe, test, expectTypeOf } from 'vitest';
import type { ReadonlyRejecters } from '@haverstack/core/testing';
import type { DoSQLiteRecordAdapter } from '../src/index.js';

// Method parameters are bivariant, so the interface's readonly parameters
// don't bind an implementation: it is checked on its own.
describe('every adapter method accepts readonly arguments', () => {
  test('DoSQLiteRecordAdapter', () => {
    expectTypeOf<ReadonlyRejecters<DoSQLiteRecordAdapter>>().toEqualTypeOf<never>();
  });
});
