import { describe, test, expect } from 'vitest';
import {
  StackError,
  StackBadRequestError,
  StackConflictError,
  StackMigrationError,
  StackNotFoundError,
  StackPayloadTooLargeError,
  StackPermissionError,
  StackSchemaDriftError,
  StackTimeoutError,
  StackValidationError,
  StackVersionConflictError,
  locatedError,
} from '../src/errors.js';
import type { StackErrorCode } from '../src/errors.js';

const RECORD = { id: 'rec000000001', typeId: 'com.example.test/note@1' };
const TO = 'com.example.test/note@2';
const CONTEXT = `Record "${RECORD.id}" could not be migrated from "${RECORD.typeId}" to "${TO}"`;

// One of each class in the taxonomy; the compiler refuses the list when a
// code is added without a sample here, so every class is held to the copy.
const samples = {
  bad_request: new StackBadRequestError('bad'),
  permission: new StackPermissionError('denied'),
  not_found: new StackNotFoundError('missing'),
  conflict: new StackConflictError('taken'),
  version_conflict: new StackVersionConflictError('stale', 'rec', 1, 2),
  validation: new StackValidationError([{ path: 'text', message: 'bad' }]),
  migration: new StackMigrationError('unbridged'),
  schema_drift: new StackSchemaDriftError('com.example.test/note@1', [
    { path: 'text', message: 'changed' },
  ]),
  payload_too_large: new StackPayloadTooLargeError('big'),
  timeout: new StackTimeoutError('slow'),
} satisfies Record<StackErrorCode, StackError>;

describe('a located StackError is a faithful copy of every class in the taxonomy', () => {
  test.each(Object.entries(samples))('%s', (_code, thrown) => {
    const located = locatedError(thrown, RECORD, TO);
    expect(Object.getPrototypeOf(located)).toBe(Object.getPrototypeOf(thrown));
    expect(located.code).toBe(thrown.code);
    expect(located.name).toBe(thrown.name);
    expect(located.message).toBe(`${CONTEXT}: ${thrown.message}`);
    expect(located.cause).toBe(thrown);
    expect(located.stack?.startsWith(`${thrown.name}: ${located.message}\n`)).toBe(true);
    const fields = (e: object) =>
      Object.fromEntries(
        Object.entries(e).filter(([k]) => !['message', 'stack', 'cause'].includes(k)),
      );
    expect(fields(located)).toEqual(fields(thrown));
    expect(String(located)).toBe(`${thrown.name}: ${located.message}`);
  });
});

describe('locating is idempotent per migration', () => {
  test('an error located for the same migration passes through', () => {
    const once = locatedError(new TypeError('no title'), RECORD, TO);
    expect(locatedError(once, RECORD, TO)).toBe(once);
  });

  test('an error located for another migration is located again', () => {
    const once = locatedError(new TypeError('no title'), RECORD, TO);
    const other = { id: 'rec000000002', typeId: RECORD.typeId };
    expect(locatedError(once, other, TO).message).toBe(
      `Record "rec000000002" could not be migrated from "${RECORD.typeId}" to "${TO}": ` +
        once.message,
    );
  });
});
