/**
 * The stats partition behind the bloat gauge.
 *
 * Every byte of the raw HTML source is put in exactly one of three classes:
 *
 *   code         the source of elements a sighted reader never sees: script, style,
 *                template, noscript, link, meta, base, iframe, object, embed, applet;
 *                comments; elements dropped as hidden (hidden, aria-hidden, inline styles,
 *                screen-reader-only classes); tracking pixels and advertising containers;
 *                inline `style` and `on*` event-handler attributes; and text that an
 *                inline style makes invisible (zero font size, transparent color).
 *   content      the source text of visible text nodes inside the main content, outside
 *                navigation, as it appears in the source (entities included).
 *   boilerplate  everything else: tags and attributes, whitespace between tags, the
 *                doctype, the <title>, and all text in navigation, headers, footers,
 *                sidebars and other chrome.
 *
 * Spans are unioned first, and content spans lose to code spans where they overlap
 * (foster-parented text can stretch a text node's span over a script), so no byte is
 * counted twice. Tokens: codeTokens = floor(codeBytes / 4), contentTokens =
 * floor(contentBytes / 4), and boilerplateTokens is the rest of rawTokens. The floors
 * can only leave tokens over, never take more than exist, so the three always sum to
 * rawTokens and none is negative; boilerplate absorbs the rounding (at most 2 tokens).
 */
import type { PageStats } from '../types';
import { utf8Length } from '../estimator';

/** Sorts and merges flat [start, end) pairs into disjoint, ordered pairs. */
function union(flat: readonly number[]): number[] {
  const n = flat.length >> 1;
  if (n === 0) return [];
  const order = new Array<number>(n);
  for (let i = 0; i < n; i++) order[i] = i;
  order.sort((a, b) => (flat[2 * a] as number) - (flat[2 * b] as number) || (flat[2 * a + 1] as number) - (flat[2 * b + 1] as number));
  const out: number[] = [];
  for (const i of order) {
    const s = flat[2 * i] as number;
    const e = flat[2 * i + 1] as number;
    const last = out.length - 1;
    if (last > 0 && s <= (out[last] as number)) {
      if (e > (out[last] as number)) out[last] = e;
    } else {
      out.push(s, e);
    }
  }
  return out;
}

/** a minus b, both disjoint and ordered. */
function subtract(a: readonly number[], b: readonly number[]): number[] {
  const out: number[] = [];
  let j = 0;
  for (let i = 0; i < a.length; i += 2) {
    let s = a[i] as number;
    const e = a[i + 1] as number;
    while (j < b.length && (b[j + 1] as number) <= s) j += 2;
    let k = j;
    while (s < e && k < b.length && (b[k] as number) < e) {
      const bs = b[k] as number;
      const be = b[k + 1] as number;
      if (bs > s) out.push(s, bs);
      s = Math.max(s, be);
      k += 2;
    }
    if (s < e) out.push(s, e);
  }
  return out;
}

function bytesOf(html: string, spans: readonly number[]): number {
  let total = 0;
  for (let i = 0; i < spans.length; i += 2) {
    const s = Math.max(0, Math.min(html.length, spans[i] as number));
    const e = Math.max(s, Math.min(html.length, spans[i + 1] as number));
    total += utf8Length(html, s, e);
  }
  return total;
}

export function partition(html: string, codeSpans: readonly number[], contentSpans: readonly number[]): PageStats {
  const rawBytes = utf8Length(html);
  const rawTokens = Math.ceil(rawBytes / 4);
  const code = union(codeSpans);
  const content = subtract(union(contentSpans), code);
  // A span edge between the two halves of a surrogate pair would count 3 + 3 bytes for
  // a 4-byte character; the clamps keep the partition exact regardless.
  const codeBytes = Math.min(bytesOf(html, code), rawBytes);
  const contentBytes = Math.min(bytesOf(html, content), rawBytes - codeBytes);
  const codeTokens = Math.floor(codeBytes / 4);
  const contentTokens = Math.floor(contentBytes / 4);
  return {
    rawBytes,
    rawTokens,
    codeTokens,
    boilerplateTokens: rawTokens - codeTokens - contentTokens,
    contentTokens,
  };
}

/** Stats for a page that could not be compiled: all of it counts as boilerplate. */
export function opaqueStats(html: string): PageStats {
  const rawBytes = utf8Length(html);
  const rawTokens = Math.ceil(rawBytes / 4);
  return { rawBytes, rawTokens, codeTokens: 0, boilerplateTokens: rawTokens, contentTokens: 0 };
}
