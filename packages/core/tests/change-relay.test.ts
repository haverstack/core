/**
 * Changes that originate elsewhere. `Stack` emits what is written through
 * it; an adapter with a feed reports what was written somewhere else, and
 * these pin how the two reach one subscriber without either deciding for
 * the other. See docs/spec/events.md § Where events come from.
 */
import { describe, test, expect, beforeEach, vi } from 'vitest';
import { Stack } from '../src/stack/stack.js';
import { StackBadRequestError, ScopeUnavailableError } from '../src/errors.js';
import { MemoryAdapter, type MemoryAdapterOpenOptions } from '../src/testing.js';
import type {
  DeepReadonly,
  RecordChange,
  StoreWriters,
  SubscribeOptions,
} from '../src/types/index.js';

const NOTE = 'com.example.test/note@1';
const OWNER = 'owner-123';
const REMOTE_EDITOR = 'did:key:zRemote';

/**
 * An adapter that also relays, standing in for the wire one. Holds the
 * subscription it was given so a test can push a frame through it and
 * assert what a subscriber saw.
 */
class RelayingMemoryAdapter extends MemoryAdapter {
  static override async open(opts: MemoryAdapterOpenOptions): Promise<RelayingMemoryAdapter> {
    return new RelayingMemoryAdapter(opts);
  }
  /** Others write the store behind it, which is why it relays. */
  override readonly writers: StoreWriters = 'shared';

  readonly relays: {
    opts: SubscribeOptions;
    push: (change: DeepReadonly<RecordChange>) => void;
    stopped: boolean;
  }[] = [];

  /** Set to reject the next relay, standing in for a feed that will not open. */
  refuseWith: Error | undefined;

  async subscribeChanges(
    opts: SubscribeOptions,
    handler: (change: DeepReadonly<RecordChange>) => void,
  ): Promise<() => void> {
    if (this.refuseWith) throw this.refuseWith;
    const relay = { opts, push: handler, stopped: false };
    this.relays.push(relay);
    return () => {
      relay.stopped = true;
    };
  }
}

const remoteChange = (overrides: Partial<RecordChange> = {}): RecordChange => ({
  kind: 'changed',
  ops: ['patch'],
  recordId: '1hk153x00001',
  typeId: NOTE,
  version: 4,
  updatedAt: new Date('2024-01-02T00:00:00.000Z'),
  actor: { subjectId: REMOTE_EDITOR },
  cursor: 'AA3f1R',
  ...overrides,
});

let adapter: RelayingMemoryAdapter;
let stack: Stack;

beforeEach(async () => {
  adapter = await RelayingMemoryAdapter.open({ ownerEntityId: OWNER });
  stack = await Stack.open(adapter);
  await stack.defineType({
    id: NOTE,
    name: 'Note',
    schema: { text: { kind: 'text', required: true } },
  });
});

describe('a stack whose adapter relays', () => {
  test('opens one relay per subscription, carrying that subscription’s filter', async () => {
    await stack.subscribe(() => {}, { filter: { typeId: NOTE }, includeRecords: true });
    await stack.subscribe(() => {}, { filter: { createdBy: { subjectId: REMOTE_EDITOR } } });

    expect(adapter.relays).toHaveLength(2);
    expect(adapter.relays[0]!.opts.filter).toEqual({ typeId: NOTE });
    expect(adapter.relays[0]!.opts.includeRecords).toBe(true);
    // The author is not in the envelope, so only the emitter holding the
    // record can answer this filter — which is why it travels.
    expect(adapter.relays[1]!.opts.filter).toEqual({ createdBy: { subjectId: REMOTE_EDITOR } });
  });

  test('delivers a relayed frame to the subscriber that opened it', async () => {
    const seen: DeepReadonly<RecordChange>[] = [];
    await stack.subscribe((c) => void seen.push(c));

    adapter.relays[0]!.push(remoteChange());

    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ recordId: '1hk153x00001', version: 4, cursor: 'AA3f1R' });
  });

  // The far end applied the filter against the record it held. Re-deriving
  // that here would need fields the envelope deliberately omits, and on a
  // purge there is nothing left to derive from at all.
  test('delivers a relayed frame without re-applying the filter locally', async () => {
    const seen: DeepReadonly<RecordChange>[] = [];
    await stack.subscribe((c) => void seen.push(c), { filter: { typeId: NOTE } });

    adapter.relays[0]!.push(remoteChange({ typeId: 'com.example.test/other@1' }));

    expect(seen).toHaveLength(1);
  });

  test('delivers a relayed purge, which carries no record to check', async () => {
    const seen: DeepReadonly<RecordChange>[] = [];
    await stack.subscribe((c) => void seen.push(c), { filter: { typeId: NOTE } });

    adapter.relays[0]!.push(
      remoteChange({ kind: 'purged', ops: ['purge'], actor: { subjectId: OWNER } }),
    );

    expect(seen[0]).toMatchObject({ kind: 'purged', ops: ['purge'] });
    expect(seen[0]).not.toHaveProperty('record');
  });

  test('routes a throwing handler’s error to onError, as a local event does', async () => {
    const onError = vi.fn();
    await stack.subscribe(
      () => {
        throw new Error('subscriber blew up');
      },
      { onError },
    );

    adapter.relays[0]!.push(remoteChange());

    expect(onError).toHaveBeenCalledOnce();
    expect((onError.mock.calls[0]![0] as Error).message).toBe('subscriber blew up');
  });

  test('passes onReset through, so a gap the adapter could not close surfaces', async () => {
    const onReset = vi.fn();
    await stack.subscribe(() => {}, { onReset });

    adapter.relays[0]!.opts.onReset?.();

    expect(onReset).toHaveBeenCalledOnce();
  });

  test('still emits local writes, so a subscriber sees its own', async () => {
    const seen: DeepReadonly<RecordChange>[] = [];
    await stack.subscribe((c) => void seen.push(c), { filter: { typeId: NOTE } });

    await stack.create(NOTE, { text: 'written here' });

    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ kind: 'created', ops: ['create'] });
  });

  test('stops the relay and the local stream on unsubscribe', async () => {
    const seen: DeepReadonly<RecordChange>[] = [];
    const unsubscribe = await stack.subscribe((c) => void seen.push(c));

    unsubscribe();
    adapter.relays[0]!.push(remoteChange());
    await stack.create(NOTE, { text: 'after' });

    expect(adapter.relays[0]!.stopped).toBe(true);
    expect(seen).toHaveLength(0);
  });

  // A subscribe() that throws must leave nothing registered: the caller
  // holds no unsubscribe function to clean up with.
  test('registers nothing locally when the relay refuses to open', async () => {
    adapter.refuseWith = new Error('no feed here');
    const seen: DeepReadonly<RecordChange>[] = [];

    await expect(stack.subscribe((c) => void seen.push(c))).rejects.toThrow('no feed here');
    await stack.create(NOTE, { text: 'after the failure' });

    expect(seen).toHaveLength(0);
  });

  test('forwards `since` to the relay, so a consumer can resume where it left off', async () => {
    await stack.subscribe(() => {}, { since: 'AA3f1R' });

    expect(adapter.relays[0]!.opts.since).toBe('AA3f1R');
  });

  // A cursor that cannot be framed would truncate the header carrying it,
  // so it is refused here rather than by whichever adapter is underneath:
  // a malformed one reports the same everywhere. See
  // docs/spec/change-feed.md § Frames.
  test.each([
    ['an empty cursor', ''],
    ['a cursor carrying a newline', 'AA3f1R\nid: forged'],
    ['a cursor outside base64url', 'AA3f1R=='],
  ])('refuses %s, and opens no relay', async (_label, since) => {
    await expect(stack.subscribe(() => {}, { since })).rejects.toBeInstanceOf(StackBadRequestError);

    expect(adapter.relays).toHaveLength(0);
  });

  // The refusal precedes the local half, so a rejected subscribe() leaves
  // nothing registered — the caller holds no unsubscribe to clean up with.
  test('registers nothing locally when it refuses a cursor', async () => {
    const seen: DeepReadonly<RecordChange>[] = [];

    await expect(stack.subscribe((c) => void seen.push(c), { since: '' })).rejects.toBeInstanceOf(
      StackBadRequestError,
    );
    await stack.create(NOTE, { text: 'after the refusal' });

    expect(seen).toHaveLength(0);
  });
});

describe('a stack whose adapter does not relay', () => {
  test('refuses `since`, which names a cursor it never minted', async () => {
    const local = await Stack.open(await MemoryAdapter.open({ ownerEntityId: OWNER }));
    await local.defineType({
      id: NOTE,
      name: 'Note',
      schema: { text: { kind: 'text', required: true } },
    });

    await expect(local.subscribe(() => {}, { since: 'AA3f1R' })).rejects.toBeInstanceOf(
      StackBadRequestError,
    );

    await local.close();
  });
});

// Others write the store, and nothing relays their changes: a stream of
// this process's own writes would pass for the whole. See
// docs/spec/events.md § Where events come from.
describe('a stack others write, with no relay', () => {
  class SharedMemoryAdapter extends MemoryAdapter {
    static override async open(opts: MemoryAdapterOpenOptions): Promise<SharedMemoryAdapter> {
      return new SharedMemoryAdapter(opts);
    }
    override readonly writers: StoreWriters = 'shared';
  }

  test('refuses subscribe()', async () => {
    const shared = await Stack.open(await SharedMemoryAdapter.open({ ownerEntityId: OWNER }));
    await expect(shared.subscribe(() => {})).rejects.toBeInstanceOf(StackBadRequestError);
    await shared.close();
  });

  test('refuses a scoped view', async () => {
    const shared = await Stack.open(await SharedMemoryAdapter.open({ ownerEntityId: OWNER }));
    expect(() => shared.asEntity(OWNER)).toThrow(ScopeUnavailableError);
    await shared.close();
  });
});

describe('a scoped view of a stack that relays', () => {
  // A relayed frame was scoped by the session that opened the feed, so no
  // narrower scope can be kept over it. See docs/spec/access-control.md
  // § Enforcement: Stack.asEntity().
  test('is refused up front, for every requester', () => {
    expect(() => stack.asEntity(REMOTE_EDITOR)).toThrow(ScopeUnavailableError);
    expect(() => stack.asEntity(REMOTE_EDITOR)).toThrow(/others write its store/);
    expect(() => stack.asEntity(OWNER)).toThrow(ScopeUnavailableError);
  });

  test('subscribes normally when the adapter relays nothing', async () => {
    const local = await Stack.open(await MemoryAdapter.open({ ownerEntityId: OWNER }));
    await local.defineType({
      id: NOTE,
      name: 'Note',
      schema: { text: { kind: 'text', required: true } },
    });

    const scoped = local.asEntity(OWNER);
    const unsubscribe = await scoped.subscribe(() => {});

    expect(unsubscribe).toBeTypeOf('function');
    await local.close();
  });

  test('refuses `since` even when the adapter relays nothing', async () => {
    const local = await Stack.open(await MemoryAdapter.open({ ownerEntityId: OWNER }));
    await local.defineType({
      id: NOTE,
      name: 'Note',
      schema: { text: { kind: 'text', required: true } },
    });

    const scoped = local.asEntity(OWNER);
    await expect(scoped.subscribe(() => {}, { since: 'AA3f1R' })).rejects.toBeInstanceOf(
      StackBadRequestError,
    );

    await local.close();
  });
});
