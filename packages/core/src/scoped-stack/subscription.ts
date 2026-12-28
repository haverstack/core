/**
 * The scoped change feed
 * -------------------------------------------------------
 * How a ScopedStack narrows the stack's change stream to what one
 * requester may read: canRead per event, decided in order, from an
 * authority snapshot held for the life of the subscription.
 * See docs/spec/events.md § Permission scoping.
 */

import { DelegationRefusedError } from '../errors.js';
import { baseIdOf } from '../schema.js';
import { Subscription, matchesFilter } from '../stack/changes.js';
import type { EmittedChange } from '../stack/changes.js';
import type { DeepReadonly, RecordChange, StackRecord, SubscribeOptions } from '../types/index.js';
import type { AuthoritySnapshot } from './authority-snapshot.js';

/**
 * A ScopedStack's delivery: canRead per event, from an authority snapshot
 * held for the subscription's life and cleared by any event that moves it.
 * Deliveries are serialized, since the async decision could otherwise
 * reorder changes, and the filter fails closed. See docs/spec/events.md § Permission scoping.
 */
export class ScopedSubscription extends Subscription {
  /** Tail of the delivery chain — see the class comment. */
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly snapshot: AuthoritySnapshot,
    private readonly canRead: (
      record: StackRecord,
      snapshot: AuthoritySnapshot,
    ) => Promise<boolean>,
    private readonly present: (record: StackRecord) => StackRecord,
    handler: (change: RecordChange) => void,
    opts: DeepReadonly<SubscribeOptions>,
  ) {
    super(handler, opts);
  }

  accept(emission: EmittedChange): void {
    // Invalidation reads every emission, including the ones this
    // subscriber may not see: a revocation the subscriber cannot read is
    // exactly the one that must still expire its cache.
    this.invalidateFor(emission);
    if (!matchesFilter(emission, this.opts.filter)) return;
    this.queue = this.queue.then(() => this.filterAndDeliver(emission));
  }

  /**
   * A held snapshot outlives the write that revokes it unless something
   * clears it. Every Record write that can move it — a `_grant`, a
   * `_group` roster, its `_charter`, a `_revocation`, a `_succession`, the
   * roster `_config` names — arrives here as an ordinary event; the snapshot
   * checks the clock itself.
   */
  private invalidateFor(emission: EmittedChange): void {
    this.snapshot.invalidateFor(baseIdOf(emission.change.typeId));
  }

  private async filterAndDeliver(emission: EmittedChange): Promise<void> {
    if (this.isClosed) return;
    try {
      // Each delivery begins as each operation does, so whatever ends a
      // delegation reaches a subscription by the same check.
      await this.snapshot.delegationHolding();
      if (!(await this.canRead(emission.record, this.snapshot))) return;
    } catch (err) {
      // Fail closed: an undecided permission question is not a yes. A
      // refused delegation refuses every later question too, so it ends
      // the subscription, as it ends a session on the wire.
      this.reportError(err);
      if (err instanceof DelegationRefusedError) this.close();
      return;
    }
    // After the permission decision, which needs the whole record, and as
    // the requester's reads present it: a frame carrying more would be a
    // read channel around the tombstone. See docs/spec/events.md
    // § Soft-deleted records reach the feed as tombstones.
    this.deliver(this.project(emission));
  }

  private project(emission: EmittedChange): EmittedChange {
    const record = this.present(emission.record);
    return record === emission.record ? emission : { ...emission, record };
  }
}
