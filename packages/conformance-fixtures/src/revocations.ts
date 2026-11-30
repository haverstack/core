import type { WireError, WireRevocationRequest } from '@haverstack/wire-types';
import { AUTH_FIXTURE_DELEGATION } from './auth.js';
import type { ConformanceFixture } from './types.js';

// POST /revocations withdraws a delegation: the owner, or an identity that
// issued a link of its chain, acting as itself, names the chain ending at
// it (docs/spec/wire-format.md § Revocations). A server that advertises
// delegations takes these. Each fixture assumes the session is the key
// its description names.

/** The CID of AUTH_FIXTURE_DELEGATION, which a revocation of it names. */
export const AUTH_FIXTURE_DELEGATION_CID = 'zdpuAyHgSVWpaZyMo36Pfq4oanEXU1CMNi67EagHapZ3jvBp5';

export const revocationFixtures: ConformanceFixture<WireRevocationRequest, WireError>[] = [
  {
    name: 'revocation-by-issuer',
    description:
      'POST /revocations from AUTH_FIXTURE_SUBJECT_DID, which issued AUTH_FIXTURE_DELEGATION, ' +
      'answers 204: the revoker writes a _revocation record naming its CID, attributed to it, ' +
      'and is shown nothing, since it cannot read that family. Revoking a revoked delegation ' +
      'again answers the same and writes nothing. From ' +
      'then on no chain through that delegation validates on this stack, and every session ' +
      'resting on one is refused with 401. The record is the stack owner’s to delete; the ' +
      'revoker cannot lift it. Only the chain’s signatures and links are checked, so a ' +
      'delegation can be revoked whatever it allows, before it starts or after it ends.',
    method: 'POST',
    path: '/revocations',
    requestBody: { delegationChain: [AUTH_FIXTURE_DELEGATION] },
    responseStatus: 204,
  },
  {
    name: 'revocation-not-an-issuer',
    description:
      'POST /revocations from a key that is neither the stack owner nor an issuer of any link ' +
      'in the chain, or from a session acting for someone else, answers 403 with code ' +
      '"permission". Withdrawing a delegation is the standing of whoever granted it.',
    method: 'POST',
    path: '/revocations',
    requestBody: { delegationChain: [AUTH_FIXTURE_DELEGATION] },
    responseStatus: 403,
    responseBody: {
      error: {
        code: 'permission',
        message:
          'Only the owner or an issuer in its chain, acting as itself, may revoke a delegation',
      },
    },
  },
  {
    name: 'revocation-chain-invalid',
    description:
      'POST /revocations whose chain does not hold — malformed, badly signed, or not ' +
      'linked from its subject — answers 400 with code "bad_request". A revoker never names ' +
      'links it could not have signed. A refused chain here is a bad request, not a 401: the ' +
      'session itself authenticated.',
    method: 'POST',
    path: '/revocations',
    requestBody: { delegationChain: ['glhA'] },
    responseStatus: 400,
    responseBody: {
      error: { code: 'bad_request', message: 'The delegation chain does not validate' },
    },
  },
];
