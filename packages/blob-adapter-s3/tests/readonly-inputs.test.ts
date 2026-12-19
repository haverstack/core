import { describe, test, expectTypeOf } from 'vitest';
import type { ReadonlyRejecters } from '@haverstack/core/testing';
import type { S3BlobAdapter } from '../src/index.js';

// Method parameters are bivariant, so the interface's readonly parameters
// don't bind an implementation: it is checked on its own.
describe('every adapter method accepts readonly arguments', () => {
  test('S3BlobAdapter', () => {
    expectTypeOf<ReadonlyRejecters<S3BlobAdapter>>().toEqualTypeOf<never>();
  });
});
