import { describe, test, expect, expectTypeOf, beforeEach } from 'vitest';
import { Stack, StackValidationError, isCompatible } from '@haverstack/core';
import type { ContentOf, TypeSchema } from '@haverstack/core';
import { MemoryAdapter } from '@haverstack/core/testing';
import {
  NOTE,
  BOOKMARK,
  TASK,
  CONTACT,
  ARTICLE,
  PLACE,
  PAGE,
  IMAGE,
  POST,
  SITE,
  POLL,
  VOTE,
  defineCommonsTypes,
} from '../src/index.js';

const ALL = [NOTE, BOOKMARK, TASK, CONTACT, ARTICLE, PLACE, PAGE, IMAGE, POST, SITE, POLL, VOTE];

let adapter: MemoryAdapter;
let stack: Stack;

beforeEach(async () => {
  adapter = await MemoryAdapter.open({ ownerEntityId: 'owner-123' });
  stack = await Stack.open(adapter);
});

describe('commons type ids', () => {
  test('every type is namespaced under org.haverstack and at version 1', () => {
    for (const type of ALL) {
      expect(type.id).toMatch(/^org\.haverstack\/[a-z]+@1$/);
    }
  });

  test('ids are unique', () => {
    expect(new Set(ALL.map((t) => t.id)).size).toBe(ALL.length);
  });
});

describe('defineCommonsTypes', () => {
  test('registers exactly the given types, unchanged on redefinition', async () => {
    const defined = await defineCommonsTypes(stack, [NOTE, TASK]);
    expect(defined.map((t) => t.id)).toEqual([NOTE.id, TASK.id]);
    expect(await stack.getType(BOOKMARK.id)).toBeNull();

    // Redefining is the idempotent no-op path — StackSchemaDriftError would
    // throw here if the constant ever drifted from what was first written.
    await expect(defineCommonsTypes(stack, [NOTE, TASK])).resolves.toBeDefined();
  });

  test('registers every commons type without drift errors', async () => {
    const defined = await defineCommonsTypes(stack, ALL);
    expect(defined).toHaveLength(ALL.length);
  });
});

describe('read-compat cores', () => {
  const cores: Record<string, TypeSchema> = {
    [NOTE.id]: { text: { kind: 'text', required: true } },
    [BOOKMARK.id]: { url: { kind: 'string', required: true } },
    [TASK.id]: {
      title: { kind: 'string', required: true },
      done: { kind: 'boolean', required: true },
    },
    [CONTACT.id]: { name: { kind: 'string', required: true } },
    [ARTICLE.id]: {
      title: { kind: 'string', required: true },
      text: { kind: 'text', required: true },
    },
    [PLACE.id]: {
      latitude: { kind: 'number', required: true },
      longitude: { kind: 'number', required: true },
    },
    [PAGE.id]: {
      slug: { kind: 'string', required: true },
      text: { kind: 'text', required: true },
    },
    [IMAGE.id]: { file: { kind: 'file-ref', required: true } },
    [POST.id]: { text: { kind: 'text', required: true } },
    [SITE.id]: {
      title: { kind: 'string', required: true },
      baseUrl: { kind: 'string', required: true },
    },
    [POLL.id]: {
      question: { kind: 'string', required: true },
      options: {
        kind: 'array',
        required: true,
        items: {
          kind: 'object',
          properties: {
            id: { kind: 'string', required: true },
            label: { kind: 'string', required: true },
          },
        },
      },
    },
    [VOTE.id]: {
      pollId: { kind: 'record-ref', required: true },
      choices: {
        kind: 'array',
        required: true,
        items: {
          kind: 'object',
          properties: {
            optionId: { kind: 'string', required: true },
            score: { kind: 'number', required: true },
          },
        },
      },
    },
  };

  test('every schema satisfies its documented read-compat core', () => {
    for (const type of ALL) {
      expect(isCompatible(type.schema, cores[type.id])).toBe(true);
    }
  });
});

describe('IMAGE', () => {
  test('file is a required file-ref field, schema-enforced', async () => {
    const defined = await defineCommonsTypes(stack, [IMAGE]);
    expect(defined[0].schema.file).toEqual({ kind: 'file-ref', required: true });
  });
});

describe('POLL and VOTE', () => {
  test('a ballot without a poll is refused at write time', async () => {
    await defineCommonsTypes(stack, [VOTE]);
    await expect(
      stack.create(VOTE.id, { choices: [{ optionId: 'a', score: 1 }] }),
    ).rejects.toBeInstanceOf(StackValidationError);
  });

  test("a poll's ballots are one content query on pollId", async () => {
    await defineCommonsTypes(stack, [POLL, VOTE]);
    const poll = await stack.collection(POLL).create({
      question: 'Lunch?',
      options: [
        { id: 'a', label: 'Tacos' },
        { id: 'b', label: 'Ramen' },
      ],
    });
    const other = await stack.collection(POLL).create({
      question: 'Dinner?',
      options: [{ id: 'a', label: 'Pizza' }],
    });
    const votes = stack.collection(VOTE);
    await votes.create({ pollId: poll.id, choices: [{ optionId: 'b', score: 1 }] });
    await votes.create({ pollId: other.id, choices: [{ optionId: 'a', score: 1 }] });

    const { records } = await votes.query({ filter: { content: { pollId: poll.id } } });
    expect(records.map((r) => r.content.choices)).toEqual([[{ optionId: 'b', score: 1 }]]);
  });
});

describe('typed handles', () => {
  test('each constant carries its family as baseId', () => {
    for (const type of ALL) {
      expect(type.baseId).toBe(type.id.slice(0, type.id.lastIndexOf('@')));
    }
  });

  test('content types derive from the schema', () => {
    expectTypeOf<ContentOf<typeof NOTE.schema>>().toEqualTypeOf<{
      text: string;
      title?: string;
      format?: string;
    }>();
    expectTypeOf<ContentOf<typeof CONTACT.schema>['emails']>().toEqualTypeOf<
      readonly { value: string; label?: string }[] | undefined
    >();
  });

  test('typed create and get round-trip through the constant', async () => {
    await defineCommonsTypes(stack, [TASK]);
    const tasks = stack.collection(TASK);
    const created = await tasks.create({ title: 'Write tests', done: false });
    expectTypeOf(created.content.done).toEqualTypeOf<boolean>();

    const read = await tasks.get(created.id);
    expect(read?.content).toEqual({ title: 'Write tests', done: false });

    // @ts-expect-error a required field is missing
    await expect(tasks.create({ title: 'No done flag' })).rejects.toThrow();
  });
});
