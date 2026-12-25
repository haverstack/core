import { describe, expect, it } from 'vitest';
import { DelegationRefusedError, Stack, StackConflictError } from '@haverstack/core';
import { MemoryAdapter } from '@haverstack/core/testing';
import { base64urlEncode } from '@haverstack/core/wire';
import {
  RECORD_COMMAND,
  SUCCEED_COMMAND,
  delegationVerifier,
  issueSuccession,
  issueSuccessorCommitment,
  validateChain,
  type Delegation,
  type UcanErrorCode,
} from '../src/index.js';
import { issue, makeSigner, NOW } from './helpers.js';

const identity = makeSigner();
const successor = makeSigner();
const newDid = makeSigner().did;
const NOTES = [['==', '.baseId', 'com.example.test/note']];

const commit = () => issueSuccessorCommitment({ identity, successorDid: successor.did });
const succeed = (exp?: number) =>
  issueSuccession({ successor, identityDid: identity.did, newDid, exp });

const read = (chain: Delegation[]) => delegationVerifier()(chain.map((d) => d.bytes));
const expectRefused = (chain: Delegation[], code: UcanErrorCode = 'unsupported') =>
  expect(read(chain)).rejects.toMatchObject({ code });

describe('the helpers', () => {
  it('a commitment delegates succeed from the identity to its successor, unbounded', async () => {
    const d = await commit();
    expect(d).toMatchObject({
      iss: identity.did,
      sub: identity.did,
      aud: successor.did,
      cmd: '/haverstack/identity/succeed',
      pol: [],
      exp: null,
    });
    expect(d.nbf).toBeUndefined();
  });

  it('a succession is the next link, from the successor to the new DID', async () => {
    expect(await succeed()).toMatchObject({
      iss: successor.did,
      sub: identity.did,
      aud: newDid,
      cmd: SUCCEED_COMMAND,
      pol: [],
      exp: null,
    });
    expect((await succeed(NOW)).exp).toBe(NOW);
  });

  it('together they are a chain from the old DID to the new one', async () => {
    await expect(validateChain([await commit(), await succeed()])).resolves.toMatchObject({
      subject: identity.did,
      audience: newDid,
    });
  });
});

describe('delegationVerifier() reads a chain as one kind', () => {
  it('a succession reports its subject, audience, bounds, CIDs and issuers, and nothing else', async () => {
    const chain = [await commit(), await succeed(NOW)];
    expect(await read(chain)).toEqual({
      kind: 'succession',
      subjectId: identity.did,
      principalId: newDid,
      notBefore: null,
      expiresAt: new Date(NOW * 1000),
      cids: chain.map((d) => d.cid),
      issuers: [identity.did, successor.did],
    });
  });

  it('a record delegation reports its families and verbs too', async () => {
    const d = await issue(identity, { audience: newDid, cmd: RECORD_COMMAND, pol: NOTES });
    expect(await read([d])).toEqual({
      kind: 'record',
      subjectId: identity.did,
      principalId: newDid,
      notBefore: null,
      expiresAt: null,
      families: ['com.example.test/note'],
      verbs: ['create', 'read', 'update', 'delete'],
      cids: [d.cid],
      issuers: [identity.did],
    });
  });

  it('refuses a succession the committed successor did not issue', async () => {
    const forged = await issueSuccession({
      successor: makeSigner(),
      identityDid: identity.did,
      newDid,
    });
    await expectRefused([await commit(), forged], 'misaligned');
  });

  it('refuses a chain mixing record and succeed commands, in either order', async () => {
    const recordLeaf = await issue(successor, {
      subject: identity.did,
      cmd: RECORD_COMMAND,
      pol: NOTES,
    });
    await expectRefused([await commit(), recordLeaf]);
    const recordRoot = await issue(identity, {
      audience: successor.did,
      cmd: RECORD_COMMAND,
      pol: NOTES,
    });
    await expectRefused([recordRoot, await succeed()]);
  });

  it('refuses a succession link with a policy', async () => {
    const narrowed = await issue(successor, {
      subject: identity.did,
      cmd: SUCCEED_COMMAND,
      pol: NOTES,
    });
    await expectRefused([await commit(), narrowed]);
  });

  // Each parent proves succeed as well as the record verbs, so a chain
  // through one would be readable as either kind.
  for (const cmd of ['/haverstack', '/']) {
    it(`refuses a record chain with a link naming ${cmd}`, async () => {
      const root = await issue(identity, { audience: successor.did, cmd, pol: NOTES });
      const leaf = await issue(successor, { subject: identity.did, cmd: RECORD_COMMAND });
      await expectRefused([root]);
      await expectRefused([root, leaf]);
    });

    it(`refuses a succession through a commitment naming ${cmd}`, async () => {
      const root = await issue(identity, { audience: successor.did, cmd });
      await expectRefused([root, await succeed()]);
    });
  }
});

describe('a commitment on an _entity card', () => {
  const open = async () =>
    Stack.open(await MemoryAdapter.open({ ownerEntityId: makeSigner().did }), {
      verifyDelegation: delegationVerifier(),
    });
  const card = (successor: Uint8Array, did = identity.did) => ({
    did,
    name: 'Alice',
    successor: base64urlEncode(successor),
  });

  it('is recorded as issued', async () => {
    const content = card((await commit()).bytes);
    expect((await (await open()).create('_entity@1', content)).content).toEqual(content);
  });

  it('is recorded for every did:key type', async () => {
    const p256 = makeSigner('ES256');
    const { bytes } = await issueSuccessorCommitment({
      identity: p256,
      successorDid: successor.did,
    });
    await expect((await open()).create('_entity@1', card(bytes, p256.did))).resolves.toBeDefined();
  });

  it('is refused for another identity, as a succession, or with a second link appended', async () => {
    const [first, second] = [(await commit()).bytes, (await succeed()).bytes];
    const stack = await open();
    for (const content of [
      card(first, makeSigner().did),
      card(second),
      card(Uint8Array.of(...first, ...second)),
    ]) {
      await expect(stack.create('_entity@1', content)).rejects.toThrow(StackConflictError);
    }
  });
});

describe('Stack.succeed()', () => {
  it('records a real chain and ends the delegations the old DID issued', async () => {
    const [commitment, succession] = [await commit(), await succeed()];
    const stack = await Stack.open(await MemoryAdapter.open({ ownerEntityId: makeSigner().did }), {
      verifyDelegation: delegationVerifier(),
    });
    await stack.create('_entity@1', {
      did: identity.did,
      name: 'Alice',
      successor: base64urlEncode(commitment.bytes),
    });
    const app = makeSigner();
    const delegation = await issue(identity, {
      audience: app.did,
      cmd: RECORD_COMMAND,
      pol: NOTES,
    });
    const session = stack.asActor({
      subjectId: identity.did,
      principalId: app.did,
      delegationChain: [delegation.bytes],
    });
    await session.query({});

    await expect(stack.succeed([commitment.bytes])).rejects.toThrow(DelegationRefusedError);
    const { content } = await stack.succeed([commitment.bytes, succession.bytes]);
    expect(content).toEqual({ from: identity.did, to: newDid, commitment: commitment.cid });
    await expect(session.query({})).rejects.toThrow(DelegationRefusedError);
  });
});
