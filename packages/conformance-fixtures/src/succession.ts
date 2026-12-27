import type {
  WireAuthError,
  WireError,
  WireSucceedRequest,
  WireSucceedResponse,
} from '@haverstack/wire-types';
import { AUTH_FIXTURE_DID } from './auth.js';
import type { ConformanceFixture } from './types.js';

// POST /identity/succeed presents a succession chain to a served stack
// (docs/spec/wire-format.md § Succession).
//
// Every fixture but the unauthenticated one assumes an undelegated session
// for AUTH_FIXTURE_DID, the new identity, and unless its description says
// otherwise a stack holding an _entity card whose `did` is
// SUCCESSION_FIXTURE_FROM and whose `successor` is
// SUCCESSION_FIXTURE_COMMITMENT, with no _succession recorded. The envelopes
// are real, so a server validates them rather than trusting their shape.

/** The old identity. Its key, and each successor key's, was discarded once the fixtures were made. */
export const SUCCESSION_FIXTURE_FROM = 'did:key:z6Mkeu8NBCQ4xKidoypovnzrCBjeHJJmLL6jinMMRXxX2rPK';

/** The commitment SUCCESSION_FIXTURE_FROM signed to its successor key, as its card records it. */
export const SUCCESSION_FIXTURE_COMMITMENT =
  'glhAnIoIHLLdkq0lXd7QNntluciTv-CbSya4inNNrU4jTb4EMPukEQ3IBZTLBUeeFwGrDfaSqibdEbX21CqALviqCaJhaEg0Ae0B7QETcW51Y2FuL2RsZ0AxLjAuMKdjYXVkeDhkaWQ6a2V5Ono2TWtvcWk5U0pzTUZ2dGY0dVJVV1NzcGRRemg1elFhZXdla042TnlXejk2NG9oMWNjbWR4HC9oYXZlcnN0YWNrL2lkZW50aXR5L3N1Y2NlZWRjZXhw9mNpc3N4OGRpZDprZXk6ejZNa2V1OE5CQ1E0eEtpZG95cG92bnpyQ0JqZUhKSm1MTDZqaW5NTVJYeFgyclBLY3BvbIBjc3VieDhkaWQ6a2V5Ono2TWtldThOQkNRNHhLaWRveXBvdm56ckNCamVISkptTEw2amluTU1SWHhYMnJQS2Vub25jZVCycy4yNveQz9Uint-AKmg5';

/** The successor key's delegation to AUTH_FIXTURE_DID, with no expiry. */
export const SUCCESSION_FIXTURE_LINK =
  'glhAPoTHjF4Ym2okqVetmO0-_9qVEe645--V1NWYGjCUuqUFau-LNyVwPQoP6NvIXUaMGqEEljSnkph2ZRYqHuTHCKJhaEg0Ae0B7QETcW51Y2FuL2RsZ0AxLjAuMKdjYXVkeDhkaWQ6a2V5Ono2TWtmc3o5b0s2aTIzNTVtdkV3dERZZEFtcUNONmttUUVUVGhKdEFSZmo5aUd1bWNjbWR4HC9oYXZlcnN0YWNrL2lkZW50aXR5L3N1Y2NlZWRjZXhw9mNpc3N4OGRpZDprZXk6ejZNa29xaTlTSnNNRnZ0ZjR1UlVXU3NwZFF6aDV6UWFld2VrTjZOeVd6OTY0b2gxY3BvbIBjc3VieDhkaWQ6a2V5Ono2TWtldThOQkNRNHhLaWRveXBvdm56ckNCamVISkptTEw2amluTU1SWHhYMnJQS2Vub25jZVD7WM2jGx2d0ecfCzeIUdGb';

/** The CID of SUCCESSION_FIXTURE_LINK, for seeding a `_revocation` of it. */
export const SUCCESSION_FIXTURE_LINK_CID = 'zdpuAtbx2bK4KyMPLubfhoFwc8rjJjA4oJhDd1AN2CJvaqwAF';

/** The same delegation made to AUTH_FIXTURE_OTHER_DID instead: valid, and not this session's. */
export const SUCCESSION_FIXTURE_FOREIGN_LINK =
  'glhA_5ivkLFSdQRTPx52BnQmFoX9W2wDb4u717lxOx4IfxlgmvF0IB4MX6CTdobt2qmCvyDl1y1e79_ifWGer4soC6JhaEg0Ae0B7QETcW51Y2FuL2RsZ0AxLjAuMKdjYXVkeDhkaWQ6a2V5Ono2TWt0cDVGdFJxajJNN0p4blB6OUpXR01DVVRFNW8zWEd0MWJyMTFUY3pLR3A3QmNjbWR4HC9oYXZlcnN0YWNrL2lkZW50aXR5L3N1Y2NlZWRjZXhw9mNpc3N4OGRpZDprZXk6ejZNa29xaTlTSnNNRnZ0ZjR1UlVXU3NwZFF6aDV6UWFld2VrTjZOeVd6OTY0b2gxY3BvbIBjc3VieDhkaWQ6a2V5Ono2TWtldThOQkNRNHhLaWRveXBvdm56ckNCamVISkptTEw2amluTU1SWHhYMnJQS2Vub25jZVArU9tyZxJoIXtBYuM986Go';

/** The same delegation as SUCCESSION_FIXTURE_LINK, expired since 2020-01-01T00:00:00Z. */
export const SUCCESSION_FIXTURE_EXPIRED_LINK =
  'glhA7nKGd6EjNxO6lAYRQ3uUt1fgqJmYf4mq-UvKpaLZ8Lw9tecxmoS-iT6-suQG_ZSq_EIK--FGvP3q6xu3aUwwCKJhaEg0Ae0B7QETcW51Y2FuL2RsZ0AxLjAuMKdjYXVkeDhkaWQ6a2V5Ono2TWtmc3o5b0s2aTIzNTVtdkV3dERZZEFtcUNONmttUUVUVGhKdEFSZmo5aUd1bWNjbWR4HC9oYXZlcnN0YWNrL2lkZW50aXR5L3N1Y2NlZWRjZXhwGl4L4QBjaXNzeDhkaWQ6a2V5Ono2TWtvcWk5U0pzTUZ2dGY0dVJVV1NzcGRRemg1elFhZXdla042TnlXejk2NG9oMWNwb2yAY3N1Yng4ZGlkOmtleTp6Nk1rZXU4TkJDUTR4S2lkb3lwb3ZuenJDQmplSEpKbUxMNmppbk1NUlh4WDJyUEtlbm9uY2VQ6-JjgjPOkxyFKpreZGRg1A';

/** A second commitment SUCCESSION_FIXTURE_FROM signed, to a rival successor key. */
export const SUCCESSION_FIXTURE_RIVAL_COMMITMENT =
  'glhAQ_nAmbI-bhCxdkgtViF4eLzrhbruTSkxVZxikL2F-jFhXGCTttadGbQjj51M3r2pzmDCJE0vLxYB84zbjTVACKJhaEg0Ae0B7QETcW51Y2FuL2RsZ0AxLjAuMKdjYXVkeDhkaWQ6a2V5Ono2TWtqWWZUdjRkdExLRDlmQVhCS1RTQXpaQXhvRHczR0RMcHNQbnhjZVhiUkpMdmNjbWR4HC9oYXZlcnN0YWNrL2lkZW50aXR5L3N1Y2NlZWRjZXhw9mNpc3N4OGRpZDprZXk6ejZNa2V1OE5CQ1E0eEtpZG95cG92bnpyQ0JqZUhKSm1MTDZqaW5NTVJYeFgyclBLY3BvbIBjc3VieDhkaWQ6a2V5Ono2TWtldThOQkNRNHhLaWRveXBvdm56ckNCamVISkptTEw2amluTU1SWHhYMnJQS2Vub25jZVAi3V_LEJNfFEyzOaNl7NP5';

/** The rival successor key's delegation to AUTH_FIXTURE_DID. */
export const SUCCESSION_FIXTURE_RIVAL_LINK =
  'glhAtucvFrFEAAxC3KM6EcIB6kN9sIKKFiW-_lYhvIph2ioNcPw-tIAnxo3V8LBCRJn02YeEBfmhwkjHOqSwdeoyDqJhaEg0Ae0B7QETcW51Y2FuL2RsZ0AxLjAuMKdjYXVkeDhkaWQ6a2V5Ono2TWtmc3o5b0s2aTIzNTVtdkV3dERZZEFtcUNONmttUUVUVGhKdEFSZmo5aUd1bWNjbWR4HC9oYXZlcnN0YWNrL2lkZW50aXR5L3N1Y2NlZWRjZXhw9mNpc3N4OGRpZDprZXk6ejZNa2pZZlR2NGR0TEtEOWZBWEJLVFNBelpBeG9EdzNHRExwc1BueGNlWGJSSkx2Y3BvbIBjc3VieDhkaWQ6a2V5Ono2TWtldThOQkNRNHhLaWRveXBvdm56ckNCamVISkptTEw2amluTU1SWHhYMnJQS2Vub25jZVCS0yT9mGNCE8Yxd1anaPE1';

const REQUEST = { method: 'POST', path: '/identity/succeed' } as const;

/** Every refusal of the chain itself. */
const refused = (message: string) => ({
  responseStatus: 401,
  responseBody: { error: { code: 'invalid_delegation' as const, message } },
});

/** Every refusal by what the stack already records. */
const conflict = (why: string) => ({
  responseStatus: 409,
  responseBody: {
    error: {
      code: 'conflict' as const,
      message: `Cannot record a succession of "${SUCCESSION_FIXTURE_FROM}": ${why}.`,
    },
  },
});

export const succeedFixtures: ConformanceFixture<
  Partial<WireSucceedRequest>,
  WireSucceedResponse | WireAuthError | WireError
>[] = [
  {
    name: 'succeed-records-the-succession',
    description:
      'POST /identity/succeed takes a succession chain, base64url envelopes root first as ' +
      '/auth/token takes a delegationChain, from the identity it names as its audience. The ' +
      'server records that AUTH_FIXTURE_DID follows SUCCESSION_FIXTURE_FROM and answers with ' +
      'the two DIDs it recorded.',
    ...REQUEST,
    requestBody: { delegationChain: [SUCCESSION_FIXTURE_COMMITMENT, SUCCESSION_FIXTURE_LINK] },
    responseStatus: 200,
    responseBody: { from: SUCCESSION_FIXTURE_FROM, to: AUTH_FIXTURE_DID },
  },
  {
    name: 'succeed-same-succession-again',
    description:
      'Presenting a chain whose succession is already recorded, with the same from, to and ' +
      'commitment, answers 200 with that succession rather than 409, so a client that lost the ' +
      'first response can retry. Assumes succeed-records-the-succession has been applied. A ' +
      'server must not record a second _succession, and finishes any move of authority the ' +
      'first request left undone.',
    ...REQUEST,
    requestBody: { delegationChain: [SUCCESSION_FIXTURE_COMMITMENT, SUCCESSION_FIXTURE_LINK] },
    responseStatus: 200,
    responseBody: { from: SUCCESSION_FIXTURE_FROM, to: AUTH_FIXTURE_DID },
  },
  {
    name: 'succeed-same-succession-after-expiry',
    description:
      'Time bounds and revocations are asked when a succession is recorded, not when it is ' +
      'presented again. Assumes succeed-records-the-succession has been applied. A chain with ' +
      'the same from, to and commitment answers 200 though its link has expired, where ' +
      'succeed-expired-link, with nothing recorded, is refused.',
    ...REQUEST,
    requestBody: {
      delegationChain: [SUCCESSION_FIXTURE_COMMITMENT, SUCCESSION_FIXTURE_EXPIRED_LINK],
    },
    responseStatus: 200,
    responseBody: { from: SUCCESSION_FIXTURE_FROM, to: AUTH_FIXTURE_DID },
  },
  {
    name: 'succeed-already-succeeded-by-another',
    description:
      'An identity is succeeded once. Assumes the stack has recorded that ' +
      'AUTH_FIXTURE_OTHER_DID follows SUCCESSION_FIXTURE_FROM, from the chain ending in ' +
      'SUCCESSION_FIXTURE_FOREIGN_LINK. A second chain from the same commitment, naming a ' +
      'different identity, is 409 / code "conflict".',
    ...REQUEST,
    requestBody: { delegationChain: [SUCCESSION_FIXTURE_COMMITMENT, SUCCESSION_FIXTURE_LINK] },
    ...conflict('another identity has already succeeded it'),
  },
  {
    name: 'succeed-unauthenticated',
    description:
      'With no bearer token, or an invalid one, the answer is 401 with no body, as on every ' +
      'other endpoint. That is what tells it apart from a refused chain, whose 401 carries a ' +
      'code: this one a client answers by authenticating.',
    ...REQUEST,
    requestBody: { delegationChain: [SUCCESSION_FIXTURE_COMMITMENT, SUCCESSION_FIXTURE_LINK] },
    responseStatus: 401,
  },
  {
    name: 'succeed-session-is-not-the-audience',
    description:
      'A valid chain to AUTH_FIXTURE_OTHER_DID, presented by a session for AUTH_FIXTURE_DID, is ' +
      '401 / code "invalid_delegation". Only the identity a chain names may present it, and no ' +
      "other standing is asked: the stack owner's session is refused the same way.",
    ...REQUEST,
    requestBody: {
      delegationChain: [SUCCESSION_FIXTURE_COMMITMENT, SUCCESSION_FIXTURE_FOREIGN_LINK],
    },
    ...refused('The delegation chain is not to the session presenting it.'),
  },
  {
    name: 'succeed-expired-link',
    description:
      'A chain whose succession link has expired is 401 / code "invalid_delegation". The ' +
      'verifier reports time bounds without enforcing them, so a server that only checks ' +
      'signatures passes every other fixture here and fails this one.',
    ...REQUEST,
    requestBody: {
      delegationChain: [SUCCESSION_FIXTURE_COMMITMENT, SUCCESSION_FIXTURE_EXPIRED_LINK],
    },
    ...refused('The delegation chain has expired.'),
  },
  {
    name: 'succeed-revoked-link',
    description:
      'A chain with a link named by a live _revocation is 401 / code "invalid_delegation". ' +
      'Assumes the stack holds one whose CID is SUCCESSION_FIXTURE_LINK_CID.',
    ...REQUEST,
    requestBody: { delegationChain: [SUCCESSION_FIXTURE_COMMITMENT, SUCCESSION_FIXTURE_LINK] },
    ...refused('The delegation chain has been revoked.'),
  },
  {
    name: 'succeed-misaligned-chain',
    description:
      'A chain that does not validate is 401 / code "invalid_delegation". Each envelope here is ' +
      'signed by the key it names, but the second was issued by a key the first does not name.',
    ...REQUEST,
    requestBody: {
      delegationChain: [SUCCESSION_FIXTURE_COMMITMENT, SUCCESSION_FIXTURE_RIVAL_LINK],
    },
    ...refused('The delegation chain does not validate.'),
  },
  {
    name: 'succeed-no-recorded-commitment',
    description:
      'A valid chain from an identity whose commitment this stack never recorded is 409 / code ' +
      '"conflict". Assumes the card for SUCCESSION_FIXTURE_FROM carries no `successor`; a stack ' +
      'with no card for it answers the same.',
    ...REQUEST,
    requestBody: { delegationChain: [SUCCESSION_FIXTURE_COMMITMENT, SUCCESSION_FIXTURE_LINK] },
    ...conflict('no _entity card in this stack records its successor commitment'),
  },
  {
    name: 'succeed-commitment-mismatch',
    description:
      'A valid chain that starts from a commitment other than the recorded one is 409 / code ' +
      '"conflict". This is what stops whoever steals the old key: they can sign a rival ' +
      'commitment and a succession from it, and nothing in that chain is invalid.',
    ...REQUEST,
    requestBody: {
      delegationChain: [SUCCESSION_FIXTURE_RIVAL_COMMITMENT, SUCCESSION_FIXTURE_RIVAL_LINK],
    },
    ...conflict('the chain does not start from the commitment its card records'),
  },
  {
    name: 'succeed-missing-chain',
    description:
      'A body without delegationChain is 400 / code "bad_request": it is not this request at ' +
      'all, so nothing is read or checked. See docs/spec/wire-format.md § Unrecognized input.',
    ...REQUEST,
    requestBody: {},
    responseStatus: 400,
    responseBody: {
      error: {
        code: 'bad_request',
        message: 'Invalid succeed body: delegationChain is required',
      },
    },
  },
  {
    name: 'succeed-empty-chain',
    description:
      'A delegationChain that is not a non-empty array of base64url strings is 422 / code ' +
      '"validation" naming the field, as it is on /auth/token.',
    ...REQUEST,
    requestBody: { delegationChain: [] },
    responseStatus: 422,
    responseBody: {
      error: {
        code: 'validation',
        message:
          'Invalid arguments:\n  delegationChain: delegationChain must be a non-empty array of base64url strings',
        details: [
          {
            path: 'delegationChain',
            message: 'delegationChain must be a non-empty array of base64url strings',
          },
        ],
      },
    },
  },
];
