/**
 * Text utilities for the compiler: normalizing page text, wrapping prose, slugs.
 */
import { MAX_TEXT_LINE_CODE_POINTS } from '../render';

/**
 * Prose is wrapped to this many terminal columns, prefixes (list markers, indentation,
 * quote marks) included. East Asian wide characters count as two columns. 72 leaves room
 * in an 80-column terminal client and keeps line endings to about 3% of the bytes.
 */
export const WRAP_COLUMNS = 72;

/** Preformatted lines longer than this are hard-split; they are never re-wrapped otherwise. */
export const MAX_PRE_LINE = MAX_TEXT_LINE_CODE_POINTS;

/** Internal marker for a `<br>` inside inline text. Page text can never contain it (see cleanText). */
export const BR = '\u0000';

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const SPACE_LIKE = /[\u{A0}\u{85}\u{1680}\u{2000}-\u{200A}\u{2028}\u{2029}\u{202F}\u{205F}]/gu;
/**
 * Characters that draw nothing and are known carriers of hidden or deceptive text:
 * C0 and C1 controls other than whitespace (this includes ESC, so no terminal escape
 * sequence survives), soft hyphen, zero-width space and word joiner, invisible math
 * operators, bidi embeddings, overrides and isolates (U+202A-202E, U+2066-2069),
 * BOM, interlinear annotation marks, Unicode tag characters (U+E0000-E007F) and the
 * supplementary variation selectors (U+E0100-E01EF), both used to smuggle text.
 * Kept: ZWJ and ZWNJ (emoji sequences and Persian or Indic text need them),
 * LRM and RLM, and the basic variation selectors U+FE00-FE0F.
 */
const INVISIBLE =
  /[\u{0}-\u{8}\u{B}\u{E}-\u{1F}\u{7F}-\u{9F}\u{AD}\u{180E}\u{200B}\u{202A}-\u{202E}\u{2060}-\u{2064}\u{2066}-\u{206F}\u{FEFF}\u{FFF9}-\u{FFFB}\u{E0000}-\u{E01EF}]/gu;

/**
 * Normalizes text taken from a page. Lone surrogates become U+FFFD, exotic spaces become
 * U+0020, invisible characters are removed (see INVISIBLE). ASCII whitespace is kept for
 * the caller to collapse or, inside `<pre>`, to keep.
 */
export function cleanText(s: string): string {
  return s.replace(LONE_SURROGATE, '\u{FFFD}').replace(SPACE_LIKE, ' ').replace(INVISIBLE, '');
}

/** Collapses ASCII whitespace runs to one space. */
export function collapse(s: string): string {
  return s.replace(/[\t\n\f\r ]+/g, ' ');
}

/** cleanText + collapse + trim, for titles and labels. */
export function cleanInline(s: string): string {
  return collapse(cleanText(s)).trim();
}

/** East Asian wide and fullwidth characters, and the common emoji blocks. */
export function isWide(cp: number): boolean {
  return (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0x303e) ||
    (cp >= 0x3041 && cp <= 0x33ff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0xa000 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe4f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1f64f) ||
    (cp >= 0x1f900 && cp <= 0x1f9ff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  );
}

const CLOSERS = new Set(Array.from('、。，．：；！？）」』】〕〉》〙〗〟”’ー…・', (c) => c.codePointAt(0) as number));

/** Code points that must not start a line: combining marks, joiners, selectors, CJK closers. */
function attachesToPrevious(cp: number): boolean {
  return (
    (cp >= 0x0300 && cp <= 0x036f) ||
    cp === 0x200c ||
    cp === 0x200d ||
    (cp >= 0xfe00 && cp <= 0xfe0f) ||
    cp === 0x20e3 ||
    (cp >= 0x1f3fb && cp <= 0x1f3ff) ||
    CLOSERS.has(cp)
  );
}

/** Display width in columns: 2 for wide characters, 1 for everything else. */
export function textWidth(s: string): number {
  let w = 0;
  for (const ch of s) w += isWide(ch.codePointAt(0) as number) ? 2 : 1;
  return w;
}

interface Unit {
  text: string;
  width: number;
  /** A space separates this unit from the previous one. */
  space: boolean;
  /** Starts with a wide character; nothing narrow is appended to it. */
  wide: boolean;
}

/** Breaks collapsed text into wrap units: words, with each wide character its own unit. */
function units(text: string): Unit[] {
  const out: Unit[] = [];
  for (const word of text.split(' ')) {
    if (word === '') continue;
    let current: Unit | null = null;
    let first = true;
    for (const ch of word) {
      const cp = ch.codePointAt(0) as number;
      const wide = isWide(cp);
      if (current !== null && attachesToPrevious(cp)) {
        current.text += ch;
        current.width += wide ? 2 : 1;
        continue;
      }
      if (wide || current === null || current.wide) {
        current = { text: ch, width: wide ? 2 : 1, space: first, wide };
        out.push(current);
      } else {
        current.text += ch;
        current.width += 1;
      }
      first = false;
    }
  }
  return out;
}

/**
 * Greedy word wrap of collapsed, trimmed text. Every line starts with `firstPrefix`
 * (first line) or `restPrefix`, and no line passes `width` columns unless a prefix
 * alone does. Units longer than a line are hard-broken between code points.
 */
export function wrap(text: string, firstPrefix = '', restPrefix = '', width = WRAP_COLUMNS): string[] {
  const lines: string[] = [];
  let line = firstPrefix;
  let col = textWidth(firstPrefix);
  let hasContent = false;
  const restCol = textWidth(restPrefix);
  const newLine = (): void => {
    lines.push(line.trimEnd());
    line = restPrefix;
    col = restCol;
    hasContent = false;
  };
  for (const unit of units(text)) {
    const sp = hasContent && unit.space ? 1 : 0;
    if (col + sp + unit.width <= width) {
      line += (sp ? ' ' : '') + unit.text;
      col += sp + unit.width;
      hasContent = true;
      continue;
    }
    if (hasContent) newLine();
    if (col + unit.width <= width) {
      line += unit.text;
      col += unit.width;
      hasContent = true;
      continue;
    }
    for (const ch of unit.text) {
      const cp = ch.codePointAt(0) as number;
      const w = isWide(cp) ? 2 : 1;
      if (hasContent && col + w > width && !attachesToPrevious(cp)) newLine();
      line += ch;
      col += w;
      hasContent = true;
    }
  }
  if (hasContent) lines.push(line.trimEnd());
  return lines;
}

/** Splits a preformatted line into chunks of at most `max` code points. */
export function splitLong(line: string, max: number): string[] {
  if (line.length <= max) return [line];
  const cps = Array.from(line);
  if (cps.length <= max) return [line];
  const out: string[] = [];
  for (let i = 0; i < cps.length; i += max) out.push(cps.slice(i, i + max).join(''));
  return out;
}

/** A node-id slug: lower-case ASCII letters, digits and dashes, at most `max` characters. */
export function slugify(s: string, max = 32): string {
  const base = s
    .normalize('NFKD')
    .replace(/[\u{300}-\u{36F}]/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (base.length <= max) return base;
  const cut = base.slice(0, max);
  const dash = cut.lastIndexOf('-');
  return (dash >= 8 ? cut.slice(0, dash) : cut).replace(/-+$/g, '');
}

/** "~420 tokens", "~1.2k tokens": the size hint on a text document's menu item. */
export function sizeHint(tokens: number): string {
  let n: string;
  if (tokens < 100) n = String(tokens);
  else if (tokens < 1000) n = String(Math.round(tokens / 10) * 10);
  else if (tokens < 100_000) n = (Math.round(tokens / 100) / 10).toFixed(1).replace(/\.0$/, '') + 'k';
  else n = String(Math.round(tokens / 1000)) + 'k';
  return `~${n} tokens`;
}
