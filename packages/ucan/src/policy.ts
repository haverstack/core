/**
 * UCAN policy language
 * -------------------------------------------------------
 * A delegation's `pol` constrains the arguments of whatever it is used to
 * authorize: an array of predicates, all of which must hold, written over
 * jq-like selectors. This module parses a policy, refusing anything outside
 * the grammar, so a delegation decodes only when its policy is well-formed.
 * It doesn't evaluate one: Haverstack reads a policy only as the list of
 * families it names (see haverstack.ts), so an evaluator would be a second
 * reading that could disagree with it.
 *
 * Where the UCAN Delegation spec is ambiguous, the reading taken here is
 * pinned by this package's tests: a quantifier (`all`, `any`) takes one
 * statement, as the spec's schema and every example give it, not the list
 * its operator table shows.
 */

import { CID } from 'multiformats/cid';
import { UcanError } from './errors.js';

/** A value in the IPLD data model, as @ipld/dag-cbor decodes it. */
export type IpldValue =
  | null
  | boolean
  | number
  | string
  | Uint8Array
  | CID
  | IpldValue[]
  | { [key: string]: IpldValue };

/**
 * `IpldValue` as an input takes it: lists and maps readonly at every depth,
 * so an `as const` literal is accepted. Every `IpldValue` is one.
 */
export type ReadonlyIpldValue =
  | null
  | boolean
  | number
  | string
  | Uint8Array
  | CID
  | readonly ReadonlyIpldValue[]
  | { readonly [key: string]: ReadonlyIpldValue };

type Segment =
  | { kind: 'field'; name: string; optional: boolean }
  | { kind: 'index'; index: number; optional: boolean }
  | { kind: 'slice'; start?: number; end?: number; optional: boolean }
  | { kind: 'values'; optional: boolean };

export type Selector = { source: string; segments: Segment[] };

export type Statement =
  | { op: '==' | '!='; selector: Selector; value: IpldValue }
  | { op: '<' | '<=' | '>' | '>='; selector: Selector; value: number }
  | { op: 'like'; selector: Selector; pattern: string }
  | { op: 'not'; statement: Statement }
  | { op: 'and' | 'or'; statements: Statement[] }
  | { op: 'all' | 'any'; selector: Selector; statement: Statement };

export type Policy = Statement[];

const malformed = (message: string): UcanError => new UcanError('malformed', message);

// -------------------------------------------------------
// Selectors
// -------------------------------------------------------

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*/;
const INT = /^-?(0|[1-9][0-9]*)$/;

/**
 * Parse a selector: `.`, then dotted fields and bracketed segments, each
 * optionally followed by `?`. A selector begins with a single dot, and no
 * two dots ever stand together.
 */
export const parseSelector = (source: string): Selector => {
  if (typeof source !== 'string' || !source.startsWith('.')) {
    throw malformed(`Selector must begin with ".": ${JSON.stringify(source)}`);
  }
  if (source === '.') return { source, segments: [] };

  const segments: Segment[] = [];
  let i = 0;
  const markOptional = () => {
    if (source[i] !== '?') return;
    while (source[i] === '?') i++;
    segments[segments.length - 1]!.optional = true;
  };

  while (i < source.length) {
    if (source[i] === '.') {
      i++;
      const ident = IDENT.exec(source.slice(i));
      if (ident) {
        segments.push({ kind: 'field', name: ident[0], optional: false });
        i += ident[0].length;
        markOptional();
        continue;
      }
      // A dot may introduce a bracket (`.[0]`) but nothing else.
      if (source[i] !== '[') throw malformed(`Invalid selector: ${JSON.stringify(source)}`);
    }
    if (source[i] !== '[') throw malformed(`Invalid selector: ${JSON.stringify(source)}`);

    const close = bracketEnd(source, i);
    const inner = source.slice(i + 1, close);
    segments.push(parseBracket(inner, source));
    i = close + 1;
    markOptional();
  }
  return { source, segments };
};

/** The index of the `]` closing the bracket opened at `open`, skipping a quoted key. */
const bracketEnd = (source: string, open: number): number => {
  let i = open + 1;
  if (source[i] === '"') {
    i++;
    while (i < source.length && source[i] !== '"') i += source[i] === '\\' ? 2 : 1;
    i++;
  }
  const close = source.indexOf(']', i);
  if (close === -1) throw malformed(`Unclosed bracket in selector: ${JSON.stringify(source)}`);
  return close;
};

const parseBracket = (inner: string, source: string): Segment => {
  if (inner === '') return { kind: 'values', optional: false };
  if (inner.startsWith('"')) {
    let name: unknown;
    try {
      name = JSON.parse(inner);
    } catch {
      throw malformed(`Invalid field name in selector: ${JSON.stringify(source)}`);
    }
    if (typeof name !== 'string') throw malformed(`Invalid selector: ${JSON.stringify(source)}`);
    return { kind: 'field', name, optional: false };
  }
  if (INT.test(inner)) return { kind: 'index', index: Number(inner), optional: false };
  const colon = inner.indexOf(':');
  if (colon !== -1) {
    const [a, b] = [inner.slice(0, colon), inner.slice(colon + 1)];
    if ((a === '' || INT.test(a)) && (b === '' || INT.test(b))) {
      return {
        kind: 'slice',
        ...(a !== '' && { start: Number(a) }),
        ...(b !== '' && { end: Number(b) }),
        optional: false,
      };
    }
  }
  throw malformed(`Invalid selector: ${JSON.stringify(source)}`);
};

// -------------------------------------------------------
// Statements
// -------------------------------------------------------

const COMPARISONS = new Set(['<', '<=', '>', '>=']);

/** Parse and validate a policy, refusing any statement outside the grammar. */
export const parsePolicy = (pol: unknown): Policy => {
  if (!Array.isArray(pol)) throw malformed('Policy must be an array of statements.');
  return pol.map(parseStatement);
};

const parseStatement = (raw: unknown): Statement => {
  if (!Array.isArray(raw) || typeof raw[0] !== 'string') {
    throw malformed(`Invalid policy statement: ${describe(raw)}`);
  }
  const op = raw[0];
  const arity = (n: number) => {
    if (raw.length !== n) throw malformed(`"${op}" takes ${n - 1} argument(s): ${describe(raw)}`);
  };
  switch (op) {
    case '==':
    case '!=':
      arity(3);
      return { op, selector: parseSelector(raw[1]), value: raw[2] as IpldValue };
    case 'like':
      arity(3);
      if (typeof raw[2] !== 'string') throw malformed(`"like" takes a string pattern.`);
      return { op, selector: parseSelector(raw[1]), pattern: raw[2] };
    case 'not':
      arity(2);
      return { op, statement: parseStatement(raw[1]) };
    case 'and':
    case 'or':
      arity(2);
      if (!Array.isArray(raw[1])) throw malformed(`"${op}" takes an array of statements.`);
      return { op, statements: raw[1].map(parseStatement) };
    case 'all':
    case 'any':
      arity(3);
      return { op, selector: parseSelector(raw[1]), statement: parseStatement(raw[2]) };
    default:
      if (COMPARISONS.has(op)) {
        arity(3);
        if (typeof raw[2] !== 'number' || !Number.isFinite(raw[2])) {
          throw malformed(`"${op}" compares against a number.`);
        }
        return {
          op: op as '<' | '<=' | '>' | '>=',
          selector: parseSelector(raw[1]),
          value: raw[2],
        };
      }
      throw malformed(`Unknown policy operator "${op}".`);
  }
};

const describe = (value: unknown): string => {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
};
