import type {
  CompiledPage,
  Entry,
  Menu,
  MenuItem,
  MenuNode,
  NodeId,
  RenderOptions,
  Rendered,
  RenderedMenu,
  RenderedText,
  TextNode,
} from './types';
import { LIMITS, clampCodePoints, clampDisplay, codePointLength, hasForbidden, sanitizeField } from './sanitize';
import { utf8Length } from './estimator';

/**
 * An `i` entry wraps into at most this many lines; text beyond them ends in an ellipsis.
 * Wrapping is friendlier than cutting, and the cap keeps every entry inside the budget
 * arithmetic below.
 */
export const MAX_INFO_LINES = 3;

/**
 * Longest text line the renderer emits, in code points. The compiler never produces a
 * longer one (it hard-splits overlong preformatted lines); a longer line in a page from
 * somewhere else is cut with an ellipsis so the budget logic can always make progress.
 */
export const MAX_TEXT_LINE_CODE_POINTS = 200;

/**
 * The smallest token budget `renderNode` accepts. Below it, it throws a RangeError.
 *
 * It is the smallest budget for which one page of any menu or text document is
 * guaranteed to hold at least one entry (or line) plus the continuation, so following
 * `next` always terminates. Bytes, worst case, with every limit at its maximum
 * (an array index has at most 10 digits):
 *
 *   selectable item   1 type + 276 display (69 code points x 4 bytes) + 1 TAB
 *                     + 255 selector + 1 TAB + 255 host + 1 TAB + 5 port + 2 CRLF   =  797
 *   info entry        3 lines x (1 + 276 + "\tfake\t(NULL)\t0" 14 + 2 CRLF)            =  879
 *   largest entry     max(797, 879)                                                   =  879
 *   "more" item       1 + "More (" 6 + 10 digits + " more entries)" 14 + 1 + 255
 *                     + 1 + 255 + 1 + 5 + 2                                           =  551
 *   terminator        ".\r\n"                                                          =    3
 *   menu page total   879 + 551 + 3                                                   = 1433
 *
 *   text line         200 code points x 4 + 1 dot-stuffing + 2 CRLF                    =  803
 *   marker line       "[Continued: lines " 18 + 10 digits + " to " 4 + 10 digits
 *                     + " are at selector " 17 + 255 + "]" 1 + 2 CRLF                   =  317
 *   text page total   803 + 317 + 3                                                   = 1123
 *
 * The estimator charges ceil(bytes / 4), so the menu case decides: ceil(1433 / 4) = 359,
 * and 358 tokens (1432 bytes) is one byte short. The host bound comes from
 * `LIMITS.hostBytes`; `renderNode` rejects a longer host.
 */
export const MIN_BUDGET_TOKENS = 359;

const TERMINATOR_BYTES = 3;
const CRLF_BYTES = 2;

function own<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

/** Bytes of one serialized menu line, CRLF included. */
function itemBytes(item: MenuItem): number {
  return (
    utf8Length(item.type) +
    utf8Length(item.display) +
    utf8Length(item.selector) +
    utf8Length(item.host) +
    String(item.port).length +
    3 + // TABs
    CRLF_BYTES
  );
}

function checkMinted(selector: string, what: string): string {
  if (typeof selector !== 'string' || hasForbidden(selector) || utf8Length(selector) > LIMITS.selectorBytes) {
    throw new Error(
      `SelectorMinter.${what} returned a selector that breaks the limits (TAB, CR, LF or NUL, or more than ${LIMITS.selectorBytes} bytes)`,
    );
  }
  return selector;
}

/** Splits info text into at most MAX_INFO_LINES display strings, each under the display limit. */
export function wrapInfo(text: string): string[] {
  const width = LIMITS.displayCodePoints - 1;
  const clean = text.replace(/[\t\r\n\0]+/g, ' ').replace(/ {2,}/g, ' ').trim();
  if (clean === '') return [''];
  // Pieces of at most `width` code points: words, with an over-long word hard-split.
  // A full-width piece never shares a line, so no space is ever added inside a word.
  const pieces: string[] = [];
  for (const word of clean.split(' ')) {
    if (word.length <= width) {
      pieces.push(word);
      continue;
    }
    const cps = Array.from(word);
    for (let i = 0; i < cps.length; i += width) pieces.push(cps.slice(i, i + width).join(''));
  }
  const lines: string[] = [];
  let line = '';
  let length = 0;
  for (const piece of pieces) {
    const pieceLength = codePointLength(piece);
    if (length === 0) {
      line = piece;
      length = pieceLength;
    } else if (length + 1 + pieceLength <= width) {
      line += ' ' + piece;
      length += 1 + pieceLength;
    } else {
      lines.push(line);
      if (lines.length === MAX_INFO_LINES) {
        // Text is left over: mark the last line as cut.
        lines[MAX_INFO_LINES - 1] = cutWithEllipsis(line, width);
        return lines;
      }
      line = piece;
      length = pieceLength;
    }
  }
  lines.push(line);
  return lines;
}

/** Marks a line as cut: appends an ellipsis, shortening the line if it has no room. */
function cutWithEllipsis(line: string, width: number): string {
  if (line.endsWith('…')) return line;
  const cps = Array.from(line);
  if (cps.length + 1 <= width) return line + '…';
  return cps.slice(0, width - 1).join('').trimEnd() + '…';
}

interface Ctx {
  readonly page: CompiledPage;
  readonly options: RenderOptions;
  readonly host: string;
  readonly port: number;
}

/** The items one entry renders to. Some entries render to none (see the comments). */
function renderEntry(ctx: Ctx, entry: Entry): MenuItem[] {
  const { minter } = ctx.options;
  switch (entry.kind) {
    case 'info':
      return wrapInfo(String(entry.text)).map((display) => ({
        type: 'i',
        display,
        selector: 'fake',
        host: '(NULL)',
        port: 0,
      }));
    case 'node': {
      const target = own(ctx.page.nodes, entry.id);
      // A dangling reference is a damaged page; rendering it would mint a dead selector.
      if (!target) return [];
      const selector = checkMinted(minter.node(entry.id, 0), 'node');
      return [
        {
          type: target.kind === 'menu' ? '1' : '0',
          display: displayOf(entry.title, target.title, entry.id),
          selector,
          host: ctx.host,
          port: ctx.port,
        },
      ];
    }
    case 'link': {
      const url = String(entry.url);
      const display = displayOf(entry.title, url);
      const served = minter.page(url);
      if (served !== null) {
        return [{ type: '1', display, selector: checkMinted(served, 'page'), host: ctx.host, port: ctx.port }];
      }
      // An `h` item's selector is `URL:<url>`. A non-http(s) URL is not a link we emit, and
      // a URL whose selector would pass 255 bytes (or hold a forbidden character) cannot be
      // written as an `h` item at all, so the entry renders to nothing.
      if (!/^https?:\/\//i.test(url)) return [];
      const selector = 'URL:' + url;
      if (hasForbidden(selector) || utf8Length(selector) > LIMITS.selectorBytes) return [];
      return [{ type: 'h', display, selector, host: ctx.host, port: ctx.port }];
    }
    case 'search': {
      const selector = minter.search(entry.form);
      // The gateway cannot serve a search whose target it does not serve.
      if (selector === null) return [];
      return [
        {
          type: '7',
          display: displayOf(entry.title, 'Search'),
          selector: checkMinted(selector, 'search'),
          host: ctx.host,
          port: ctx.port,
        },
      ];
    }
    default:
      return [];
  }
}

function displayOf(...candidates: unknown[]): string {
  for (const c of candidates) {
    if (typeof c !== 'string') continue;
    const d = clampDisplay(c.replace(/[\t\r\n\0]+/g, ' ').trim());
    if (d !== '') return d;
  }
  return '(untitled)';
}

function moreItem(ctx: Ctx, id: NodeId, next: number, total: number): MenuItem {
  const remaining = total - next;
  return {
    type: '1',
    display: clampDisplay(`More (${remaining} more ${remaining === 1 ? 'entry' : 'entries'})`),
    selector: checkMinted(ctx.options.minter.node(id, next), 'node'),
    host: ctx.host,
    port: ctx.port,
  };
}

function renderMenu(ctx: Ctx, node: MenuNode, offset: number, budgetBytes: number | null): RenderedMenu {
  const entries = node.entries;
  const total = entries.length;
  if (offset >= total) return { kind: 'menu', menu: { items: [] } };

  if (budgetBytes === null) {
    const items: MenuItem[] = [];
    for (let i = offset; i < total; i++) items.push(...renderEntry(ctx, entries[i] as Entry));
    return { kind: 'menu', menu: { items } };
  }

  // Greedy: add entries while the page could still fit. Remember the longest prefix that
  // fits together with a "more" item pointing at the rest.
  const items: MenuItem[] = [];
  let used = TERMINATOR_BYTES;
  let bestCut = -1;
  let bestItemCount = 0;
  let bestMore: MenuItem | null = null;
  for (let i = offset; i < total; i++) {
    const rendered = renderEntry(ctx, entries[i] as Entry);
    let bytes = 0;
    for (const item of rendered) bytes += itemBytes(item);
    if (used + bytes > budgetBytes) break;
    items.push(...rendered);
    used += bytes;
    const k = i + 1;
    if (k === total) return { kind: 'menu', menu: { items } };
    const more = moreItem(ctx, node.id, k, total);
    if (used + itemBytes(more) <= budgetBytes) {
      bestCut = k;
      bestItemCount = items.length;
      bestMore = more;
    }
  }
  if (bestMore === null) {
    // MIN_BUDGET_TOKENS makes this unreachable: one worst-case entry plus a worst-case
    // "more" item always fits. Reaching it means a limit was not enforced.
    throw new Error('renderNode: budget too small to make progress (internal error)');
  }
  return {
    kind: 'menu',
    menu: { items: [...items.slice(0, bestItemCount), bestMore] },
    next: bestCut,
  };
}

/** A text line as the renderer emits it: no CR or LF, at most MAX_TEXT_LINE_CODE_POINTS. */
function safeLine(line: unknown): string {
  const s = typeof line === 'string' ? line : String(line);
  const flat = s.includes('\r') || s.includes('\n') ? s.replace(/\r\n|\r|\n/g, ' ') : s;
  return clampCodePoints(flat, MAX_TEXT_LINE_CODE_POINTS);
}

function lineBytes(line: string): number {
  return utf8Length(line) + (line.startsWith('.') ? 1 : 0) + CRLF_BYTES;
}

function marker(ctx: Ctx, id: NodeId, next: number, total: number): string {
  const selector = checkMinted(ctx.options.minter.node(id, next), 'node');
  return `[Continued: lines ${next + 1} to ${total} are at selector ${selector}]`;
}

function renderText(ctx: Ctx, node: TextNode, offset: number, budgetBytes: number | null): RenderedText {
  const source = node.lines;
  const total = source.length;
  if (offset >= total) return { kind: 'text', doc: { lines: [] } };
  const lines: string[] = [];
  if (budgetBytes === null) {
    for (let i = offset; i < total; i++) lines.push(safeLine(source[i]));
    return { kind: 'text', doc: { lines } };
  }
  let used = TERMINATOR_BYTES;
  let bestCut = -1;
  let bestCount = 0;
  let bestMarker: string | null = null;
  for (let i = offset; i < total; i++) {
    const line = safeLine(source[i]);
    const bytes = lineBytes(line);
    if (used + bytes > budgetBytes) break;
    lines.push(line);
    used += bytes;
    const k = i + 1;
    if (k === total) return { kind: 'text', doc: { lines } };
    const m = marker(ctx, node.id, k, total);
    if (used + lineBytes(m) <= budgetBytes) {
      bestCut = k;
      bestCount = lines.length;
      bestMarker = m;
    }
  }
  if (bestMarker === null) {
    throw new Error('renderNode: budget too small to make progress (internal error)');
  }
  return { kind: 'text', doc: { lines: [...lines.slice(0, bestCount), bestMarker] }, next: bestCut };
}

/**
 * Renders one node of a compiled page into the wire model.
 *
 * - Returns `null` when the page has no node with that id.
 * - Every emitted item satisfies `LIMITS`. A minted selector that breaks a limit is a bug
 *   in the minter and throws.
 * - With `maxTokens`: `estimateTokens(serializeMenu(menu))` (or `serializeText(doc)`) never
 *   exceeds it, and what was cut is reachable through the "more" item or marker line
 *   described on `RenderedMenu.next` and `RenderedText.next`.
 * - An `offset` at or past the end gives an empty menu or document, not an error.
 *
 * Also throws a RangeError when `host` holds TAB, CR, LF or NUL or passes
 * `LIMITS.hostBytes`, or when `port` is not an integer from 0 to 65535.
 * Entries that cannot be written within the limits render to no items: a link whose
 * `URL:` selector would pass 255 bytes, a search the minter does not serve, and a node
 * entry whose target is missing. Continuation still counts them as visited.
 */
export function renderNode(page: CompiledPage, id: NodeId, options: RenderOptions): Rendered | null {
  const { maxTokens } = options;
  if (maxTokens !== undefined && !(maxTokens >= MIN_BUDGET_TOKENS)) {
    throw new RangeError(`maxTokens must be at least ${MIN_BUDGET_TOKENS}`);
  }
  const host = options.host;
  if (typeof host !== 'string' || hasForbidden(host) || utf8Length(host) > LIMITS.hostBytes) {
    throw new RangeError(`host must hold no TAB, CR, LF or NUL and at most ${LIMITS.hostBytes} bytes`);
  }
  const port = options.port;
  if (!Number.isInteger(port) || port < 0 || port > LIMITS.maxPort) {
    throw new RangeError(`port must be an integer from 0 to ${LIMITS.maxPort}`);
  }
  const node = own(page.nodes, id);
  if (!node) return null;
  const rawOffset = options.offset ?? 0;
  const offset = Number.isNaN(rawOffset) ? 0 : Math.max(0, Math.floor(rawOffset));
  // ceil(bytes / 4) <= maxTokens  <=>  bytes <= 4 * floor(maxTokens)
  const budgetBytes = maxTokens === undefined ? null : 4 * Math.floor(Math.min(maxTokens, Number.MAX_SAFE_INTEGER / 4));
  const ctx: Ctx = { page, options, host, port };
  return node.kind === 'menu' ? renderMenu(ctx, node, offset, budgetBytes) : renderText(ctx, node, offset, budgetBytes);
}

/** A menu holding one type `3` item, for reporting a failure to a client. */
export function errorMenu(message: string, home: { host: string; port: number }): Menu {
  const display = clampDisplay(String(message).replace(/[\t\r\n\0]+/g, ' ').trim()) || 'Error';
  const port = Number.isInteger(home.port) && home.port >= 0 && home.port <= LIMITS.maxPort ? home.port : 0;
  return { items: [{ type: '3', display, selector: '', host: sanitizeField(String(home.host)), port }] };
}
