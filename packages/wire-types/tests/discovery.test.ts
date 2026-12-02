import { describe, it, expect } from 'vitest';
import {
  WIRE_PROTOCOL_VERSION,
  parseProtocolVersion,
  isProtocolCompatible,
  normalizeCapabilities,
  supportsDelegation,
} from '../src/index.js';
import type { DiscoveryCapabilities } from '../src/index.js';
import { NATIVE_SORT_FIELDS } from '@haverstack/core';
import type { StackCapabilities } from '@haverstack/core';

describe('parseProtocolVersion', () => {
  it('splits a MAJOR.MINOR version', () => {
    expect(parseProtocolVersion('1.0')).toEqual({ major: 1, minor: 0 });
    expect(parseProtocolVersion('12.34')).toEqual({ major: 12, minor: 34 });
  });

  it('returns null for anything that is not MAJOR.MINOR', () => {
    for (const bad of ['1', '1.0.0', 'v1.0', '1.x', '', ' 1.0']) {
      expect(parseProtocolVersion(bad)).toBeNull();
    }
  });
});

describe('isProtocolCompatible', () => {
  it('accepts a matching major', () => {
    expect(isProtocolCompatible('1.0', '1.0')).toBe(true);
  });

  it('accepts either side having the higher minor', () => {
    expect(isProtocolCompatible('1.9', '1.0')).toBe(true);
    expect(isProtocolCompatible('1.0', '1.9')).toBe(true);
  });

  it('rejects a differing major in either direction', () => {
    expect(isProtocolCompatible('2.0', '1.0')).toBe(false);
    expect(isProtocolCompatible('1.0', '2.0')).toBe(false);
  });

  it('rejects an unparseable version rather than guessing', () => {
    expect(isProtocolCompatible('', '1.0')).toBe(false);
    expect(isProtocolCompatible('v1', '1.0')).toBe(false);
  });

  it('compares against this package’s own version by default', () => {
    expect(isProtocolCompatible(WIRE_PROTOCOL_VERSION)).toBe(true);
  });
});

// -------------------------------------------------------
// normalizeCapabilities — one rule for absent, malformed and
// unrecognized alike, so no call site defaults a key of its own.
// -------------------------------------------------------

const NONE: StackCapabilities = {
  filter: { content: 'none', contentPresent: false, contentByType: false, search: false },
  sort: { fields: ['createdAt'], contentField: false, contentFieldByType: false },
  limits: { attachmentBytes: null, contentBytes: null },
};

describe('normalizeCapabilities', () => {
  it('reads createdAt into sort.fields whatever is declared', () => {
    expect(normalizeCapabilities({ sort: { fields: ['version'] } }).sort.fields).toEqual([
      'createdAt',
      'version',
    ]);
  });

  it('reads what a server declares', () => {
    expect(
      normalizeCapabilities({
        filter: { content: 'path', contentPresent: true, contentByType: true, search: true },
        sort: { fields: ['createdAt', 'version'], contentField: true, contentFieldByType: true },
        limits: { attachmentBytes: 52428800, contentBytes: 1048576 },
      }),
    ).toEqual({
      filter: { content: 'path', contentPresent: true, contentByType: true, search: true },
      sort: { fields: ['createdAt', 'version'], contentField: true, contentFieldByType: true },
      limits: { attachmentBytes: 52428800, contentBytes: 1048576 },
    });
  });

  // The gate this package puts on a sort field is one of four that narrow
  // to the same set; each rejects silently, so a column added to
  // NATIVE_SORT_FIELDS and missed here would simply stop being advertised.
  it('keeps every field NATIVE_SORT_FIELDS names, and nothing else', () => {
    expect(
      normalizeCapabilities({ sort: { fields: [...NATIVE_SORT_FIELDS, 'name'] } }).sort.fields,
    ).toEqual([...NATIVE_SORT_FIELDS]);
  });

  it('reads a per-Type flag that is not true as false', () => {
    for (const flag of [1, 'true', null, undefined]) {
      const read = normalizeCapabilities({
        filter: { content: 'path', contentByType: flag as unknown as boolean },
        sort: { contentFieldByType: flag as unknown as boolean },
      });
      expect([read.filter.contentByType, read.sort.contentFieldByType]).toEqual([false, false]);
    }
  });

  // These travel in the POST /records/query body, which a server reaching
  // no content does not serve, so what it declares for them is unhonorable.
  it('reads what needs the query body as false beside a reach of none', () => {
    const read = normalizeCapabilities({
      filter: { content: 'none', contentPresent: true, contentByType: true },
      sort: { contentFieldByType: true },
    });
    expect([
      read.filter.contentPresent,
      read.filter.contentByType,
      read.sort.contentFieldByType,
    ]).toEqual([false, false, false]);
  });

  it('reads an absent capabilities object as declaring nothing', () => {
    expect(normalizeCapabilities(undefined)).toEqual(NONE);
    expect(normalizeCapabilities({})).toEqual(NONE);
  });

  it('reads an absent group as declaring nothing, not as inheriting its siblings', () => {
    expect(normalizeCapabilities({ filter: { content: 'path' } })).toEqual({
      ...NONE,
      filter: { content: 'path', contentPresent: false, contentByType: false, search: false },
    });
  });

  // A rung this client has never heard of places nowhere on the ladder, so
  // the only reading available is the bottom of it. Refusing a query is
  // recoverable; presenting an unfiltered superset as a filtered result
  // is not.
  it('reads an unrecognized content reach as none', () => {
    for (const reach of ['range', 'PATH', 'true', '']) {
      expect(normalizeCapabilities({ filter: { content: reach } }).filter.content).toBe('none');
    }
  });

  // Only `true` is a declaration; a server sending anything else has not
  // said it honors the key, whatever that value's truthiness.
  it('reads a non-boolean flag as false', () => {
    const capabilities = {
      filter: { contentPresent: 'yes', search: 1 },
      sort: { contentField: {} },
    } as unknown as DiscoveryCapabilities;
    expect(normalizeCapabilities(capabilities)).toEqual(NONE);
  });

  it('drops a sort field outside the native set rather than naming it back', () => {
    expect(
      normalizeCapabilities({ sort: { fields: ['createdAt', 'slug', 'id'] } }).sort.fields,
    ).toEqual(['createdAt']);
  });

  // Null is "this client cannot pre-check", never "unbounded" and never
  // undefined leaking into the numeric comparison Stack.create() makes
  // against it. The server's own ceiling stays authoritative.
  it('reads an absent or unusable limit as null', () => {
    const capabilities = {
      limits: { attachmentBytes: '52428800', contentBytes: Number.NaN },
    } as unknown as DiscoveryCapabilities;
    expect(normalizeCapabilities(capabilities).limits).toEqual({
      attachmentBytes: null,
      contentBytes: null,
    });
    expect(normalizeCapabilities({ limits: { attachmentBytes: 0 } }).limits.attachmentBytes).toBe(
      0,
    );
  });
});

// A delegation is a chain any key-proving method can carry, so whether a
// server takes one is read from `delegations` alone.
describe('supportsDelegation', () => {
  it('asks for the format by its tag, whatever the methods', () => {
    const auth = { methods: [], delegations: ['ucan/dlg@1.0.0'] } as never;
    expect(supportsDelegation({ auth }, 'ucan/dlg@1.0.0')).toBe(true);
    expect(supportsDelegation({ auth }, 'other/dlg@1.0.0')).toBe(false);
    expect(supportsDelegation({}, 'ucan/dlg@1.0.0')).toBe(false);
  });
});
