import { readFileSync } from 'node:fs';
import { describe, test, expect, expectTypeOf } from 'vitest';
import { generateSealingKeyBytes, sealingKeyId } from '@haverstack/core/seal';
import type { ReadonlyRejecters } from '@haverstack/core/testing';
import type * as recovery from '../src/recovery.js';
import {
  RecoveryError,
  didFromSeed,
  fromRecoveryPhrases,
  toRecoveryPhrases,
} from '../src/index.js';
import type { RecoveryErrorCode } from '../src/index.js';
import { combine, split } from '../src/slip39.js';

const randomSeed = () => crypto.getRandomValues(new Uint8Array(32));

const refusal = async (run: () => unknown): Promise<RecoveryErrorCode> => {
  try {
    await run();
  } catch (error) {
    expect(error).toBeInstanceOf(RecoveryError);
    return (error as RecoveryError).code;
  }
  throw new Error('Expected a refusal.');
};

/** Every way to pick `k` of `items`. */
const choose = <T>(items: T[], k: number): T[][] => {
  if (k === 0) return [[]];
  return items.flatMap((item, i) => choose(items.slice(i + 1), k - 1).map((c) => [item, ...c]));
};

describe('official SLIP-39 test vectors', () => {
  // Verbatim from github.com/trezor/python-shamir-mnemonic, which
  // slip-0039.md § Test vectors names as their home.
  type Vector = [description: string, phrases: string[], secret: string, xprv: string];
  const vectors = JSON.parse(
    readFileSync(new URL('./slip39-vectors.json', import.meta.url), 'utf8'),
  ) as Vector[];

  test('the whole published set is here', () => {
    expect(vectors).toHaveLength(45);
  });

  // An empty secret marks a set that must be refused.
  test.each(vectors)('%s', async (_description, phrases, secret) => {
    if (secret === '') {
      await refusal(() => combine(phrases, 'TREZOR'));
    } else {
      expect(Buffer.from(combine(phrases, 'TREZOR')).toString('hex')).toBe(secret);
    }
  });

  test.each<[description: string, code: RecoveryErrorCode]>([
    ['21. Mnemonic with invalid checksum (256 bits)', 'invalid-phrase'],
    ['22. Mnemonic with invalid padding (256 bits)', 'invalid-phrase'],
    ['24. Basic sharing 2-of-3 (256 bits)', 'too-few-shares'],
    ['25. Mnemonics with different identifiers (256 bits)', 'mixed-shares'],
    ['32. Mnemonics giving an invalid digest (256 bits)', 'mixed-shares'],
    ['33. Insufficient number of groups (256 bits, case 1)', 'too-few-shares'],
  ])('%s is refused as %s', async (description, code) => {
    const [, phrases] = vectors.find(([name]) => name === description)!;
    expect(await refusal(() => combine(phrases, 'TREZOR'))).toBe(code);
  });
});

describe('round trip', () => {
  test('1-of-1 is one 33-word phrase that rebuilds the seed', async () => {
    const seed = randomSeed();
    const phrases = toRecoveryPhrases(seed, { threshold: 1, shares: 1 });
    expect(phrases).toHaveLength(1);
    expect(phrases[0]!.split(' ')).toHaveLength(33);
    expect(await fromRecoveryPhrases(phrases)).toEqual(seed);
  });

  test.each([
    [2, 2],
    [2, 3],
    [3, 5],
    [4, 6],
  ])('any %i of %i shares rebuild the seed', async (threshold, shares) => {
    const seed = randomSeed();
    const phrases = toRecoveryPhrases(seed, { threshold, shares });
    expect(phrases).toHaveLength(shares);
    for (const chosen of choose(phrases, threshold)) {
      expect(await fromRecoveryPhrases(chosen)).toEqual(seed);
    }
  });

  test('16 shares, the most SLIP-39 allows, rebuild the seed in any order', async () => {
    const seed = randomSeed();
    const phrases = toRecoveryPhrases(seed, { threshold: 16, shares: 16 });
    expect(await fromRecoveryPhrases(phrases.reverse())).toEqual(seed);
  });

  test('a phrase is read whatever its case and spacing', async () => {
    const seed = randomSeed();
    const [phrase] = toRecoveryPhrases(seed, { threshold: 1, shares: 1 });
    const typed = `  ${phrase!.toUpperCase().replaceAll(' ', '\n ')} `;
    expect(await fromRecoveryPhrases([typed])).toEqual(seed);
  });

  test('the passphrase is empty', () => {
    const seed = randomSeed();
    expect(combine(toRecoveryPhrases(seed, { threshold: 1, shares: 1 }), '')).toEqual(seed);
  });

  test('the caller keeps its seed', () => {
    const seed = randomSeed();
    const before = Uint8Array.from(seed);
    toRecoveryPhrases(seed, { threshold: 2, shares: 3 });
    expect(seed).toEqual(before);
  });
});

describe('refusals', () => {
  test('fewer shares than the threshold', async () => {
    const phrases = toRecoveryPhrases(randomSeed(), { threshold: 3, shares: 5 });
    expect(await refusal(() => fromRecoveryPhrases(phrases.slice(0, 2)))).toBe('too-few-shares');
    expect(await refusal(() => fromRecoveryPhrases([]))).toBe('too-few-shares');
  });

  test('one share given twice counts once', async () => {
    const [phrase] = toRecoveryPhrases(randomSeed(), { threshold: 2, shares: 3 });
    expect(await refusal(() => fromRecoveryPhrases([phrase!, phrase!]))).toBe('too-few-shares');
  });

  test('more shares than the threshold', async () => {
    const phrases = toRecoveryPhrases(randomSeed(), { threshold: 2, shares: 3 });
    expect(await refusal(() => fromRecoveryPhrases(phrases))).toBe('too-many-shares');
  });

  test('shares from two splits, even of one seed', async () => {
    const seed = randomSeed();
    const first = toRecoveryPhrases(seed, { threshold: 2, shares: 3 });
    const second = toRecoveryPhrases(seed, { threshold: 2, shares: 3 });
    expect(await refusal(() => fromRecoveryPhrases([first[0]!, second[1]!]))).toBe('mixed-shares');
  });

  test('a corrupted word, in the word list or not', async () => {
    const [phrase] = toRecoveryPhrases(randomSeed(), { threshold: 1, shares: 1 });
    const words = phrase!.split(' ');
    const listed = words[10] === 'academic' ? 'acid' : 'academic';
    for (const wrong of [listed, 'haverstack']) {
      const corrupted = words.map((word, i) => (i === 10 ? wrong : word)).join(' ');
      expect(await refusal(() => fromRecoveryPhrases([corrupted]))).toBe('invalid-phrase');
    }
  });

  test('a rebuilt key that is not the expected one', async () => {
    const seed = randomSeed();
    const phrases = toRecoveryPhrases(seed, { threshold: 1, shares: 1 });
    const expectedDid = await didFromSeed(seed);
    const otherDid = await didFromSeed(randomSeed());
    expect(await fromRecoveryPhrases(phrases, { expectedDid })).toEqual(seed);
    expect(await refusal(() => fromRecoveryPhrases(phrases, { expectedDid: otherDid }))).toBe(
      'wrong-key',
    );
  });

  test('a SLIP-39 set holding something other than a 32-byte seed', async () => {
    const phrases = split(new Uint8Array(16), 1, 1, '');
    expect(await refusal(() => fromRecoveryPhrases(phrases))).toBe('invalid-seed');
    expect(
      await refusal(() => toRecoveryPhrases(new Uint8Array(16), { threshold: 1, shares: 1 })),
    ).toBe('invalid-seed');
  });

  test.each([
    [0, 1],
    [1, 2],
    [3, 2],
    [2, 17],
    [1.5, 3],
  ])('a %d-of-%d split', async (threshold, shares) => {
    expect(await refusal(() => toRecoveryPhrases(randomSeed(), { threshold, shares }))).toBe(
      'invalid-split',
    );
  });
});

test('every recovery function accepts readonly arguments', () => {
  expectTypeOf<ReadonlyRejecters<typeof recovery>>().toEqualTypeOf<never>();
});

test("shares of a group's sealing key rebuild it, and its key id proves it", async () => {
  const bytes = generateSealingKeyBytes();
  const shares = toRecoveryPhrases(bytes, { threshold: 3, shares: 5 });
  const rebuilt = await fromRecoveryPhrases(shares.slice(2));
  expect(await sealingKeyId(rebuilt)).toBe(await sealingKeyId(bytes));
});
