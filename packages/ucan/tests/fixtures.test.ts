/**
 * The delegation and succession fixtures in @haverstack/conformance-fixtures are real
 * UCAN envelopes, so a server can validate them rather than trust their
 * shape. These pin that they validate, and fail, as the fixtures say.
 */

import { describe, expect, it } from 'vitest';
import {
  AUTH_FIXTURE_DELEGATION,
  AUTH_FIXTURE_DID,
  AUTH_FIXTURE_FOREIGN_DELEGATION,
  AUTH_FIXTURE_OTHER_DID,
  AUTH_FIXTURE_SUBJECT_DID,
  SUCCESSION_FIXTURE_COMMITMENT,
  SUCCESSION_FIXTURE_FOREIGN_LINK,
  SUCCESSION_FIXTURE_FROM,
  SUCCESSION_FIXTURE_LINK,
  SUCCESSION_FIXTURE_LINK_CID,
  authTokenFixtures,
  succeedFixtures,
} from '@haverstack/conformance-fixtures';
import { DelegationRefusedError, Stack, StackError } from '@haverstack/core';
import { MemoryAdapter } from '@haverstack/core/testing';
import { parseSucceedBody } from '@haverstack/core/wire';
import { delegationVerifier } from '../src/index.js';

const openStack = async () =>
  Stack.open(await MemoryAdapter.open({ ownerEntityId: 'did:key:z6MkFixtureOwner' }), {
    verifyDelegation: delegationVerifier(),
  });

const decode = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64url'));

describe('delegation fixtures', () => {
  it('the delegated-token fixture carries a chain from its subject to the fixture DID', async () => {
    const fixture = authTokenFixtures.find((f) => f.name === 'auth-token-issues-delegated-token')!;
    expect(fixture.requestBody!.delegationChain).toEqual([AUTH_FIXTURE_DELEGATION]);
    const accepted = await (
      await openStack()
    ).verifyDelegationChain!([decode(AUTH_FIXTURE_DELEGATION)], { principalId: AUTH_FIXTURE_DID });
    expect(accepted.subjectId).toBe(AUTH_FIXTURE_SUBJECT_DID);
    expect(accepted.expiresAt).toBeNull();
    expect(accepted.families).toEqual(['com.example/note']);
    expect(accepted.verbs).toEqual(['create', 'read', 'update', 'delete']);
    expect((fixture.responseBody as { subjectId: string }).subjectId).toBe(
      AUTH_FIXTURE_SUBJECT_DID,
    );
  });

  it('the foreign delegation is valid for another key and refused for the fixture DID', async () => {
    const chain = [decode(AUTH_FIXTURE_FOREIGN_DELEGATION)];
    const stack = await openStack();
    await expect(
      stack.verifyDelegationChain!(chain, { principalId: AUTH_FIXTURE_OTHER_DID }),
    ).resolves.toMatchObject({
      subjectId: AUTH_FIXTURE_SUBJECT_DID,
    });
    await expect(
      stack.verifyDelegationChain!(chain, { principalId: AUTH_FIXTURE_DID }),
    ).rejects.toThrow(DelegationRefusedError);
  });
});

const recordTheSuccession = (stack: Stack) =>
  stack.succeed([SUCCESSION_FIXTURE_COMMITMENT, SUCCESSION_FIXTURE_LINK].map(decode));

/** The state each fixture's description assumes, beyond the recorded commitment. */
const SEEDS: Record<string, (stack: Stack) => Promise<unknown>> = {
  'succeed-same-succession-again': recordTheSuccession,
  'succeed-same-succession-after-expiry': recordTheSuccession,
  'succeed-already-succeeded-by-another': (stack) =>
    stack.succeed([SUCCESSION_FIXTURE_COMMITMENT, SUCCESSION_FIXTURE_FOREIGN_LINK].map(decode)),
  'succeed-revoked-link': (stack) =>
    stack.create('_revocation@1', { cid: SUCCESSION_FIXTURE_LINK_CID }),
};

describe('succession fixtures', () => {
  // The unauthenticated one is refused before a stack is asked anything.
  for (const fixture of succeedFixtures.filter((f) => f.name !== 'succeed-unauthenticated')) {
    it(`${fixture.name}: a real stack answers as the fixture says`, async () => {
      const stack = await openStack();
      await stack.create('_entity@1', {
        did: SUCCESSION_FIXTURE_FROM,
        name: 'Alice',
        ...(fixture.name !== 'succeed-no-recorded-commitment' && {
          successor: SUCCESSION_FIXTURE_COMMITMENT,
        }),
      });
      await SEEDS[fixture.name]?.(stack);

      const session = stack.asActor({ subjectId: AUTH_FIXTURE_DID, principalId: AUTH_FIXTURE_DID });
      const answer = async () => {
        const { delegationChain } = parseSucceedBody(fixture.requestBody);
        const { from, to } = (await session.succeed(delegationChain.map(decode))).content;
        return { from, to };
      };
      const body = fixture.responseBody!;
      if (!('error' in body)) {
        expect(await answer()).toEqual(body);
        return;
      }
      const err = (await answer().catch((e: unknown) => e)) as Error;
      if (err instanceof StackError) expect(err.code).toBe(body.error.code);
      else {
        expect(err).toBeInstanceOf(DelegationRefusedError);
        expect(body.error.code).toBe('invalid_delegation');
      }
      // Pins which refusal it is: several share a code.
      if (fixture.name !== 'succeed-misaligned-chain') {
        expect(err.message).toBe(body.error.message);
      }
    });
  }
});
