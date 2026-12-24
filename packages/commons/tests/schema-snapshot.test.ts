/**
 * Holds the exported commons types to the definitions existing stacks already
 * store. `fixtures/schemas-v1.json` is that stored side, as literal data, and
 * each entry is redefined with the current export through the library's own
 * drift check. See docs/spec/data-model.md § Schema drift detection.
 *
 * When the snapshot may change: a new type, or a new version of a type, is
 * added to it as a new entry. An existing entry is never edited or removed,
 * since stacks already hold it. If a test here fails on an existing entry,
 * the change to `src/` needs a new type version, not a new snapshot.
 */

import { describe, test, expect } from 'vitest';
import { Stack, StackSchemaDriftError } from '@haverstack/core';
import type { DeepReadonly, StackType, TypeHandle } from '@haverstack/core';
import { MemoryAdapter } from '@haverstack/core/testing';
import * as commons from '../src/index.js';
import schemasV1 from './fixtures/schemas-v1.json';

// Imported JSON widens each `kind` to `string`, which no TypeSchema accepts.
const snapshot = schemasV1 as unknown as DeepReadonly<Pick<StackType, 'id' | 'name' | 'schema'>[]>;

const exported: DeepReadonly<TypeHandle[]> = Object.values(commons).filter(
  (value) => typeof value !== 'function',
);

const openStack = async (): Promise<Stack> =>
  Stack.open(await MemoryAdapter.open({ ownerEntityId: 'owner-123' }));

describe('commons schema snapshot', () => {
  test('holds exactly the exported types', () => {
    expect(snapshot.map((t) => t.id).sort()).toEqual(exported.map((t) => t.id).sort());
  });

  test.each(snapshot)('a stack holding $id accepts its current definition', async (stored) => {
    const stack = await openStack();
    await stack.defineType(stored);

    const current = exported.filter((t) => t.id === stored.id);
    await expect(commons.defineCommonsTypes(stack, current)).resolves.toHaveLength(1);
  });

  test.each(snapshot)('a stack holding $id refuses an added required field', async (stored) => {
    const stack = await openStack();
    await stack.defineType(stored);

    const redefined = {
      ...stored,
      schema: { ...stored.schema, addedRequired: { kind: 'string', required: true } },
    } as const;
    await expect(stack.defineType(redefined)).rejects.toThrow(StackSchemaDriftError);
  });
});
