/**
 * Succession
 * -------------------------------------------------------
 * `POST /identity/succeed`: presenting a succession chain.
 * See docs/spec/wire-format.md § Succession.
 */

/** The request body, re-exported from `@haverstack/core/wire`, whose parser returns it. */
export type { WireSucceedRequest } from '@haverstack/core/wire';

/** The `200` body: the succession the stack holds, whether this request recorded it or an earlier one did. */
export type WireSucceedResponse = {
  from: string;
  to: string;
};
