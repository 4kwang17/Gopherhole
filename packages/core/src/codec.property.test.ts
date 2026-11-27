/**
 * Invariants 1 (menu round trip), 3 (text round trip) and 4 (termination) from
 * .kiro/steering/gopher-protocol.md, plus the compact form's length promise.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { formatMenuCompact, parseMenu, parseText, serializeMenu, serializeText, type Menu, type MenuItem } from './index';
import { utf8Length } from './estimator';
import { hostileString, runs } from './test-helpers';

const RUNS = runs(400);
const noForbidden = (s: string): string => s.replace(/[\t\r\n\0]/g, '');
const noLineBreak = (s: string): string => s.replace(/[\r\n]/g, '');

/** A valid field: anything except TAB, CR, LF and NUL. Leading dots, a lone ".", menu-shaped text, astral and lone surrogates included. */
const field = hostileString.map(noForbidden);
/** A valid type: one well-formed code point other than TAB, CR, LF or NUL. */
const type = fc.oneof(
  fc.constantFrom('0', '1', '3', '7', 'i', 'h', '.', '+', 'g', 'I', '\u{1F600}', '\u{E9}'),
  fc.string({ unit: 'binary', minLength: 1, maxLength: 1 }).filter((c) => !/[\t\r\n\0]/.test(c)),
);
const port = fc.integer({ min: 0, max: 65535 });

const validItem: fc.Arbitrary<MenuItem> = fc.record({ type, display: field, selector: field, host: field, port });
const validMenu: fc.Arbitrary<Menu> = fc.record({ items: fc.array(validItem, { maxLength: 12 }) });

/** Anything at all, including fields holding the characters that frame the wire format. */
const hostileItem: fc.Arbitrary<MenuItem> = fc.record({
  type: hostileString,
  display: hostileString,
  selector: hostileString,
  host: hostileString,
  port: fc.oneof(port, fc.constantFrom(-1, 65536, 1.5, Number.NaN, Number.POSITIVE_INFINITY)),
});
const hostileMenu: fc.Arbitrary<Menu> = fc.record({ items: fc.array(hostileItem, { maxLength: 12 }) });

const validLine = hostileString.map(noLineBreak);
const validDoc = fc.record({ lines: fc.array(fc.oneof(validLine, fc.constantFrom('.', '..', '.x', '', ' .')), { maxLength: 15 }) });
const hostileDoc = fc.record({ lines: fc.array(hostileString, { maxLength: 15 }) });

/** Checks invariant 4 on one wire string and returns its lines without the terminator. */
function checkFraming(wire: string): string[] {
  expect(wire.endsWith('\r\n')).toBe(true);
  const lines = wire.slice(0, -2).split('\r\n');
  expect(lines[lines.length - 1]).toBe('.');
  const body = lines.slice(0, -1);
  for (const line of body) {
    expect(line).not.toBe('.');
    expect(line).not.toMatch(/[\r\n]/);
  }
  return body;
}

describe('invariant 1: menu round trip', () => {
  it('parsing a serialized valid menu returns the same menu', () => {
    fc.assert(
      fc.property(validMenu, (menu) => {
        expect(parseMenu(serializeMenu(menu))).toEqual(menu);
      }),
      RUNS,
    );
  });

  it('also holds when the wire uses bare LF line endings', () => {
    fc.assert(
      fc.property(validMenu, (menu) => {
        expect(parseMenu(serializeMenu(menu).replace(/\r\n/g, '\n'))).toEqual(menu);
      }),
      RUNS,
    );
  });
});

describe('invariant 3: text round trip', () => {
  it('parsing a serialized document returns the same lines, dots included', () => {
    fc.assert(
      fc.property(validDoc, (doc) => {
        expect(parseText(serializeText(doc))).toEqual(doc);
      }),
      RUNS,
    );
  });
});

describe('invariant 4: termination', () => {
  it('every serialized menu ends with exactly one terminator line and holds one line per item', () => {
    fc.assert(
      fc.property(hostileMenu, (menu) => {
        const body = checkFraming(serializeMenu(menu));
        expect(body).toHaveLength(menu.items.length);
        for (const line of body) expect(line.split('\t')).toHaveLength(4);
        expect(parseMenu(serializeMenu(menu)).items).toHaveLength(menu.items.length);
      }),
      RUNS,
    );
  });

  it('every serialized text document ends with exactly one terminator line', () => {
    fc.assert(
      fc.property(hostileDoc, (doc) => {
        checkFraming(serializeText(doc));
      }),
      RUNS,
    );
  });
});

describe('formatMenuCompact', () => {
  it('is never longer than the wire form, in characters or bytes', () => {
    fc.assert(
      fc.property(hostileMenu, field, port, (menu, host, p) => {
        const compact = formatMenuCompact(menu, { host, port: p });
        const wire = serializeMenu(menu);
        expect(compact.length).toBeLessThanOrEqual(wire.length);
        expect(utf8Length(compact)).toBeLessThanOrEqual(utf8Length(wire));
        expect(compact.split('\n').length).toBe(Math.max(1, menu.items.length));
      }),
      RUNS,
    );
  });
});
