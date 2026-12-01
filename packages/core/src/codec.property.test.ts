/**
 * Invariants 1 (menu round trip), 3 (text round trip) and 4 (termination) from
 * .kiro/steering/gopher-protocol.md, plus the compact form's length promise.
 *
 * Also covers the properties derived in .kiro/specs/codec-properties/:
 *   P2  no forged items — parsed item count equals input item count
 *   P5  forbidden chars never appear in wire fields
 *   P6  clampDisplay result has fewer than 70 code points
 *   P7  port round trip: 0–65535 preserved; hostile values become 0
 *   P8  type: exactly one code point after round trip
 *   P9  sanitizeField never increases UTF-8 byte length (codec-level sanity)
 *   P10 parseRequest round trip for arbitrary clean selectors
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { clampDisplay, formatMenuCompact, parseMenu, parseRequest, parseText, serializeMenu, serializeText, type Menu, type MenuItem } from './index';
import { utf8Length } from './estimator';
import { codePointLength, sanitizeField } from './sanitize';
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

// ---------------------------------------------------------------------------
// New properties from .kiro/specs/codec-properties/
// ---------------------------------------------------------------------------

/** Splits a serialized menu wire into its per-item lines (excludes the terminator). */
function menuItemLines(wire: string): string[] {
  const lines = wire.split('\r\n');
  // Last two entries: the terminator '.' and an empty string after the final \r\n.
  return lines.slice(0, -2);
}

// T1 — P2: parsed item count equals input item count for any hostile menu
describe('P2: no forged items — item count is preserved', () => {
  it('parseMenu(serializeMenu(M)).items.length === M.items.length for any hostile menu', () => {
    fc.assert(
      fc.property(hostileMenu, (menu) => {
        const parsed = parseMenu(serializeMenu(menu));
        expect(parsed.items).toHaveLength(menu.items.length);
      }),
      RUNS,
    );
  });
});

// T2 — P5: forbidden characters never appear in item fields in the wire output
describe('P5: forbidden characters never appear inside wire item fields', () => {
  it('no TAB, CR, LF or NUL inside any field of serializeMenu for any hostile input', () => {
    fc.assert(
      fc.property(hostileMenu, (menu) => {
        const wire = serializeMenu(menu);
        // Split into per-item lines (before the terminator).
        for (const line of menuItemLines(wire)) {
          // Each line is: <type><display>\t<selector>\t<host>\t<port>
          // Split on TAB gives: ["<type><display>", "<selector>", "<host>", "<port>"]
          // The type is exactly one code point (may be two UTF-16 chars for astral).
          const cp = line.codePointAt(0) as number;
          const typeLen = cp > 0xffff ? 2 : 1;
          const typeChar = line.slice(0, typeLen);
          // Split the whole line on TAB to get the 4 columns.
          const allFields = line.split('\t');
          // allFields[0] is typeChar + displayField
          const displayField = allFields[0]?.slice(typeLen) ?? '';
          const selectorField = allFields[1] ?? '';
          const hostField = allFields[2] ?? '';
          // port field (allFields[3]) is digits only, not a text field — no check needed.
          for (const [name, value] of [
            ['type', typeChar],
            ['display', displayField],
            ['selector', selectorField],
            ['host', hostField],
          ] as const) {
            expect(value, `field "${name}" in line ${JSON.stringify(line)} holds forbidden char`).not.toMatch(/[\t\r\n\0]/);
          }
        }
      }),
      RUNS,
    );
  });
});

// T3 — P6: clampDisplay always produces fewer than 70 code points
describe('P6: clampDisplay result always has fewer than 70 code points', () => {
  it('clampDisplay(s) has fewer than 70 code points for any string s', () => {
    fc.assert(
      fc.property(hostileString, (s) => {
        const result = clampDisplay(s);
        expect(codePointLength(result)).toBeLessThan(70);
      }),
      RUNS,
    );
  });

  it('clampDisplay does not add characters: result length ≤ input length', () => {
    fc.assert(
      fc.property(hostileString, (s) => {
        const result = clampDisplay(s);
        // After sanitizing (removing forbidden chars), the input could be shorter.
        // The clamped result is never longer than the sanitized input.
        const sanitized = sanitizeField(s);
        expect(codePointLength(result)).toBeLessThanOrEqual(codePointLength(sanitized));
      }),
      RUNS,
    );
  });
});

// T4 — P7: port round trip through serializeMenu/parseMenu
describe('P7: port round trip', () => {
  it('valid ports (0–65535) are preserved through serializeMenu/parseMenu', () => {
    fc.assert(
      fc.property(port, (p) => {
        const wire = serializeMenu({ items: [{ type: '0', display: 'x', selector: 's', host: 'h.example', port: p }] });
        const parsed = parseMenu(wire);
        expect(parsed.items[0]?.port).toBe(p);
      }),
      RUNS,
    );
  });

  it('ports with Math.trunc() outside [0, 65535] parse back as 0; others parse as Math.trunc(port)', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.double({ noNaN: false, noDefaultInfinity: false }),
          fc.integer({ min: -100000, max: 100000 }),
          fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 65536, 100000, -1, 1.5, -0.5, 65535.9),
        ),
        (p) => {
          const wire = serializeMenu({ items: [{ type: '0', display: 'x', selector: 's', host: 'h.example', port: p }] });
          const parsed = parseMenu(wire);
          // wirePort uses Math.trunc, then checks [0, 65535]. Negative zero is treated as 0.
          const truncated = Number.isFinite(p) ? Math.trunc(p) : NaN;
          // Negative zero: Math.trunc(-0) === -0, and -0 >= 0 is true, so it serializes as "0".
          const inRange = Number.isInteger(truncated) && truncated >= 0 && truncated <= 65535;
          const expected = inRange ? (truncated === 0 ? 0 : truncated) : 0;
          expect(parsed.items[0]?.port).toBe(expected);
        },
      ),
      RUNS,
    );
  });
});

// T5 — P8: parsed type is always exactly one Unicode code point
describe('P8: type is exactly one code point after round trip', () => {
  it('for any string used as type, parseMenu returns a type of exactly one code point', () => {
    fc.assert(
      fc.property(hostileString, (typeStr) => {
        const wire = serializeMenu({ items: [{ type: typeStr, display: 'x', selector: 's', host: 'h.example', port: 70 }] });
        const parsed = parseMenu(wire);
        const item = parsed.items[0];
        expect(item).toBeDefined();
        expect(codePointLength(item?.type ?? '')).toBe(1);
      }),
      RUNS,
    );
  });

  it('a type whose only characters are TAB, CR, LF or NUL becomes i', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom('\t', '\r', '\n', '\0'), { minLength: 1, maxLength: 10 }).map((cs) => cs.join('')),
        (typeStr) => {
          const wire = serializeMenu({ items: [{ type: typeStr, display: 'x', selector: 's', host: 'h.example', port: 70 }] });
          const parsed = parseMenu(wire);
          expect(parsed.items[0]?.type).toBe('i');
        },
      ),
      RUNS,
    );
  });

  it('an empty type string becomes i', () => {
    const wire = serializeMenu({ items: [{ type: '', display: 'x', selector: 's', host: 'h.example', port: 70 }] });
    const parsed = parseMenu(wire);
    expect(parsed.items[0]?.type).toBe('i');
  });
});

// T6 — P10: parseRequest round trip for arbitrary clean selectors
describe('P10: parseRequest round trip', () => {
  /** A string with no TAB, CR or LF. */
  const cleanStr = hostileString.map((s) => s.replace(/[\t\r\n]/g, ''));

  it('parseRequest(selector + "\\r\\n") returns { selector } for any clean selector', () => {
    fc.assert(
      fc.property(cleanStr, (sel) => {
        const result = parseRequest(sel + '\r\n');
        expect(result.selector).toBe(sel);
        expect(result.search).toBeUndefined();
      }),
      RUNS,
    );
  });

  it('parseRequest(selector + TAB + search + "\\r\\n") returns both fields for any clean strings', () => {
    fc.assert(
      fc.property(cleanStr, cleanStr, (sel, search) => {
        const result = parseRequest(sel + '\t' + search + '\r\n');
        expect(result.selector).toBe(sel);
        expect(result.search).toBe(search);
      }),
      RUNS,
    );
  });

  it('extra TABs after the search string are ignored; selector and first search segment are correct', () => {
    fc.assert(
      fc.property(cleanStr, cleanStr, cleanStr, (sel, search, extra) => {
        const result = parseRequest(sel + '\t' + search + '\t' + extra + '\r\n');
        expect(result.selector).toBe(sel);
        expect(result.search).toBe(search);
      }),
      RUNS,
    );
  });
});

// T7 — P9 (codec-level sanity): sanitizeField never increases UTF-8 byte length
describe('P9 (sanity): sanitizeField never increases UTF-8 byte length', () => {
  it('utf8Length(sanitizeField(s)) <= utf8Length(s) for any string s', () => {
    fc.assert(
      fc.property(hostileString, (s) => {
        expect(utf8Length(sanitizeField(s))).toBeLessThanOrEqual(utf8Length(s));
      }),
      RUNS,
    );
  });

  it('sanitizeField is idempotent: applying it twice gives the same result', () => {
    fc.assert(
      fc.property(hostileString, (s) => {
        const once = sanitizeField(s);
        const twice = sanitizeField(once);
        expect(twice).toBe(once);
      }),
      RUNS,
    );
  });
});
