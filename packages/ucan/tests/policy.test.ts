import { describe, expect, it } from 'vitest';
import { parsePolicy, parseSelector, UcanError } from '../src/index.js';

// A policy is parsed, never evaluated: a delegation decodes only when its
// policy is well-formed, and Haverstack reads it as a list of families.
describe('selectors', () => {
  it.each(['.', '.a', '.a.b', '.["a b"]', '.a[0]', '.a[-1]', '.a[1:2]', '.a[]', '.a?', '.a[0]?'])(
    'parse %j',
    (s) => {
      expect(parseSelector(s).source).toBe(s);
    },
  );

  it.each(['', 'title', '..', '.a..b', '...', '.a.', '.[x]', '.[', '.a b'])('refuse %j', (s) => {
    expect(() => parseSelector(s)).toThrow(UcanError);
  });
});

describe('policies', () => {
  it('parse the statement forms the spec defines', () => {
    const pol = [
      ['==', '.a', 1],
      ['!=', '.a', 'x'],
      ['<', '.n', 2],
      ['like', '.s', '*@example.com'],
      ['not', ['==', '.a', 1]],
      ['and', [['==', '.a', 1]]],
      ['or', []],
      ['all', '.xs', ['==', '.', 1]],
      ['any', '.xs', ['==', '.', 1]],
    ];
    expect(parsePolicy(pol).map((s) => s.op)).toEqual([
      '==',
      '!=',
      '<',
      'like',
      'not',
      'and',
      'or',
      'all',
      'any',
    ]);
  });

  it.each([
    'not an array',
    [['nope', '.a', 1]],
    [['==', 'a', 1]],
    [['==', '.a']],
    [['<', '.a', '1']],
    [['like', '.a', 1]],
    [['and', ['==', '.a', 1]]],
    [['all', '.a', 'x']],
  ])('refuse the malformed policy %j', (pol) => {
    expect(() => parsePolicy(pol)).toThrow(UcanError);
  });
});
