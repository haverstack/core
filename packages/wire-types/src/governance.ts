/**
 * Governance log
 * -------------------------------------------------------
 * `GET /governance`: the changes made to who governs the stack.
 * See docs/spec/wire-format.md § Governance log.
 */

import type { GovernanceLogEntry } from '@haverstack/core';
import { serializeJournalEntry, type WireJournalEntry } from './journal.js';

/** A journal entry whole, beside the Record whose journal holds it. */
export type WireGovernanceLogEntry = {
  recordId: string;
  entry: WireJournalEntry;
};

/**
 * The response envelope of `GET /governance`. `cursor` is opaque, and the
 * only end-of-log signal: it is what to send as the next `after`, and null
 * once nothing follows.
 */
export type WireGovernanceLogResponse = {
  entries: WireGovernanceLogEntry[];
  cursor: string | null;
};

export const serializeGovernanceLogEntry = (e: GovernanceLogEntry): WireGovernanceLogEntry => ({
  recordId: e.recordId,
  entry: serializeJournalEntry(e.entry),
});
