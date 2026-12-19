import { describe, test, expect, expectTypeOf } from 'vitest';
import type { ReadonlyRejecters } from '@haverstack/core/testing';
import type * as ucan from '../src/index.js';
import { validateChain } from '../src/index.js';
import { issue, makeSigner } from './helpers.js';

describe('every exported function accepts readonly arguments', () => {
  test('the package', () => {
    expectTypeOf<ReadonlyRejecters<typeof ucan>>().toEqualTypeOf<never>();
  });

  test('a policy and a chain written as const are accepted', async () => {
    const issuer = makeSigner();
    const pol = [['==', '.baseId', 'com.example.test/note']] as const;
    const meta = { tags: ['a', 'b'] } as const;
    const delegation = await issue(issuer, { audience: issuer.did, pol, meta });
    const chain = [delegation] as const;
    const { delegations } = await validateChain(chain);
    expect(delegations).toEqual([delegation]);
    expect(delegations[0]).not.toBe(delegation);
  });
});
