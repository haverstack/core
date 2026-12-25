/**
 * Roster
 * -------------------------------------------------------
 * `GET /roster`: the `_group` Record that is the stack's own roster.
 * See docs/spec/wire-format.md § Roster.
 */

import type { WireRecord } from './records.js';

/**
 * The `200` body of `GET /roster`: the Record itself, as `GET /records/:id`
 * serves one. No roster, and one the requester cannot read, are both `404`.
 */
export type WireRosterResponse = WireRecord;
