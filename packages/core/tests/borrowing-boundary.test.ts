import { describe, test, expectTypeOf } from 'vitest';
import type * as core from '../src/index.js';
import type * as adapter from '../src/adapter/index.js';
import type * as wire from '../src/wire/index.js';
import type * as did from '../src/did/index.js';
import type * as testing from '../src/testing.js';
import type { ScopedStack } from '../src/scoped-stack/scoped-stack.js';
import type { StackClient } from '../src/stack/client.js';
import type { Collection } from '../src/collection.js';
import type { Lenders, ModuleLenders } from '../src/testing.js';
import type { DeepReadonly, StackBlobAdapter, StackRecordAdapter } from '../src/types/index.js';

// See docs/spec.md § Owned and borrowed lists.
describe('every boundary parameter borrows', () => {
  test('Lenders names a method that takes a list, or hands one to a callback, without lending it', () => {
    type Probe = {
      lends(ids: string[]): void;
      borrows(ids: DeepReadonly<string[]>): void;
      handsOut(handler: (ids: string[]) => void): void;
      handsOutInOptions(opts: { onIds?: (ids: string[]) => void }): void;
      lendsOut(handler: (ids: DeepReadonly<string[]>) => void): void;
      n: number;
    };
    expectTypeOf<Lenders<Probe>>().toEqualTypeOf<'lends' | 'handsOut' | 'handsOutInOptions'>();
  });

  test('ModuleLenders names functions, constructors, statics and instance methods', () => {
    type Probe = {
      f(ids: string[]): void;
      C: {
        new (ids: string[]): { m(ids: string[]): void; ok(ids: DeepReadonly<string[]>): void };
        open(ids: string[]): void;
      };
    };
    expectTypeOf<ModuleLenders<Probe>>().toEqualTypeOf<'f' | 'new C' | 'C.open' | 'C#m'>();
  });

  test('the interfaces an app and an adapter implement', () => {
    expectTypeOf<Lenders<StackClient>>().toEqualTypeOf<never>();
    expectTypeOf<Lenders<ScopedStack>>().toEqualTypeOf<never>();
    expectTypeOf<Lenders<Collection<{ title: string; tags?: string[] }>>>().toEqualTypeOf<never>();
    expectTypeOf<Lenders<StackRecordAdapter>>().toEqualTypeOf<never>();
    expectTypeOf<Lenders<StackBlobAdapter>>().toEqualTypeOf<never>();
  });

  test("everything the package's entry points export", () => {
    expectTypeOf<ModuleLenders<typeof core>>().toEqualTypeOf<never>();
    expectTypeOf<ModuleLenders<typeof adapter>>().toEqualTypeOf<never>();
    expectTypeOf<ModuleLenders<typeof wire>>().toEqualTypeOf<never>();
    expectTypeOf<ModuleLenders<typeof did>>().toEqualTypeOf<never>();
    expectTypeOf<ModuleLenders<typeof testing>>().toEqualTypeOf<never>();
  });
});
