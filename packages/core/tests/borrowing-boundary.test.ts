import { describe, test, expectTypeOf } from 'vitest';
import type * as core from '../src/index.js';
import type * as adapter from '../src/adapter/index.js';
import type * as wire from '../src/wire/index.js';
import type { Stack } from '../src/stack/stack.js';
import type { ScopedStack } from '../src/scoped-stack/scoped-stack.js';
import type { StackClient } from '../src/stack/client.js';
import type { Collection } from '../src/collection.js';
import type { Lenders, MemoryAdapter } from '../src/testing.js';
import type { StackBlobAdapter, StackRecordAdapter } from '../src/types/index.js';

describe('every boundary parameter borrows', () => {
  test('Lenders names a method that takes a list it does not borrow', () => {
    type Probe = { lends(ids: string[]): void; borrows(ids: readonly string[]): void; n: number };
    expectTypeOf<Lenders<Probe>>().toEqualTypeOf<'lends'>();
  });

  test('the app-facing API', () => {
    expectTypeOf<Lenders<StackClient>>().toEqualTypeOf<never>();
    expectTypeOf<Lenders<Stack>>().toEqualTypeOf<never>();
    expectTypeOf<Lenders<ScopedStack>>().toEqualTypeOf<never>();
    expectTypeOf<Lenders<Collection<{ title: string; tags?: string[] }>>>().toEqualTypeOf<never>();
  });

  test('the adapter contract', () => {
    expectTypeOf<Lenders<StackRecordAdapter>>().toEqualTypeOf<never>();
    expectTypeOf<Lenders<StackBlobAdapter>>().toEqualTypeOf<never>();
    expectTypeOf<Lenders<MemoryAdapter>>().toEqualTypeOf<never>();
  });

  test("every function the package's entry points export", () => {
    expectTypeOf<Lenders<typeof core>>().toEqualTypeOf<never>();
    expectTypeOf<Lenders<typeof adapter>>().toEqualTypeOf<never>();
    expectTypeOf<Lenders<typeof wire>>().toEqualTypeOf<never>();
  });
});
