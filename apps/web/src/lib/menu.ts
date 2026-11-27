/**
 * How the terminal shows and selects menu items. Pure functions over the wire
 * model; no DOM.
 */
import type { MenuItem } from '@gopherhole/core';

export type ItemKind = 'menu' | 'text' | 'search' | 'external' | 'error' | 'info' | 'unsupported';

export interface ItemClass {
  readonly kind: ItemKind;
  /** Short text tag shown before the title. Empty for `i` lines. */
  readonly tag: string;
  /** Spoken before the title by screen readers, in place of the tag. */
  readonly spoken: string;
  readonly selectable: boolean;
}

const UNSUPPORTED: ItemClass = { kind: 'unsupported', tag: '', spoken: 'Unsupported item', selectable: false };

export function classifyItem(item: MenuItem): ItemClass {
  switch (item.type) {
    case '1':
      return { kind: 'menu', tag: 'DIR', spoken: 'Menu', selectable: true };
    case '0':
      return { kind: 'text', tag: 'TXT', spoken: 'Text', selectable: true };
    case '7':
      return { kind: 'search', tag: 'FIND', spoken: 'Search', selectable: true };
    case 'h':
      return {
        kind: 'external',
        tag: 'OUT',
        spoken: 'External link',
        selectable: externalUrl(item) !== null,
      };
    case '3':
      return { kind: 'error', tag: 'ERR', spoken: 'Error', selectable: false };
    case 'i':
      return { kind: 'info', tag: '', spoken: '', selectable: false };
    default:
      return { ...UNSUPPORTED, tag: `(${item.type.slice(0, 1)})` };
  }
}

/** The http(s) URL of an `h` item (`URL:<absolute url>`), or null for anything else. */
export function externalUrl(item: MenuItem): string | null {
  if (item.type !== 'h' || !item.selector.startsWith('URL:')) return null;
  try {
    const url = new URL(item.selector.slice(4));
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

/** Plain hostname of a URL, for showing where a link goes. */
export function hostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

export function isSelectable(items: readonly MenuItem[], index: number): boolean {
  const item = items[index];
  return item !== undefined && classifyItem(item).selectable;
}

export function selectableIndexes(items: readonly MenuItem[]): number[] {
  const out: number[] = [];
  items.forEach((item, index) => {
    if (classifyItem(item).selectable) out.push(index);
  });
  return out;
}

/** The number shown before each selectable item (1-based), or null for lines that cannot be selected. */
export function itemNumbers(items: readonly MenuItem[]): (number | null)[] {
  let n = 0;
  return items.map((item) => (classifyItem(item).selectable ? ++n : null));
}

export function firstSelectable(items: readonly MenuItem[]): number | null {
  return selectableIndexes(items)[0] ?? null;
}

export function lastSelectable(items: readonly MenuItem[]): number | null {
  const all = selectableIndexes(items);
  return all[all.length - 1] ?? null;
}

/**
 * Moves the selection by `delta` selectable items, stopping at either end.
 * From no selection, any move selects the first (or, moving up, the last) item.
 */
export function moveSelection(
  items: readonly MenuItem[],
  current: number | null,
  delta: number,
): number | null {
  const all = selectableIndexes(items);
  if (all.length === 0) return null;
  const at = current === null ? -1 : all.indexOf(current);
  if (at === -1) return delta < 0 ? (all[all.length - 1] ?? null) : (all[0] ?? null);
  const next = Math.min(all.length - 1, Math.max(0, at + delta));
  return all[next] ?? null;
}

/** Index of the item shown with number `n`, or null. */
export function indexForNumber(items: readonly MenuItem[], n: number): number | null {
  if (!Number.isInteger(n) || n < 1) return null;
  return selectableIndexes(items)[n - 1] ?? null;
}

/** The next type 7 item after `current`, wrapping around, or null when the menu has none. */
export function nextSearchItem(items: readonly MenuItem[], current: number | null): number | null {
  const searches = selectableIndexes(items).filter((i) => items[i]?.type === '7');
  if (searches.length === 0) return null;
  const after = searches.find((i) => current === null || i > current);
  return after ?? searches[0] ?? null;
}

// ---------------------------------------------------------------------------
// Number keys: typing 1 then 2 quickly selects item 12.
// ---------------------------------------------------------------------------

export interface DigitBuffer {
  readonly digits: string;
  /** Time of the last digit, in milliseconds. */
  readonly at: number;
}

export const DIGIT_TIMEOUT_MS = 900;

/**
 * Adds a typed digit. A digit continues the buffer when it comes within the timeout
 * and the longer number still names an item; otherwise it starts a new number.
 * Returns the buffer and the item number it names (null when it names none).
 */
export function pushDigit(
  buffer: DigitBuffer | null,
  digit: string,
  now: number,
  count: number,
  timeoutMs: number = DIGIT_TIMEOUT_MS,
): { buffer: DigitBuffer; number: number | null } {
  const continues = buffer !== null && now - buffer.at <= timeoutMs;
  if (continues) {
    const longer = buffer.digits + digit;
    const n = Number(longer);
    if (n >= 1 && n <= count) return { buffer: { digits: longer, at: now }, number: n };
  }
  const n = Number(digit);
  return { buffer: { digits: digit, at: now }, number: n >= 1 && n <= count ? n : null };
}
