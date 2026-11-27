/**
 * The extraction pass: one walk over the parse5 tree that turns the page into
 *   - a stream of headings, wrapped text blocks, links and anchors from the main content,
 *   - link groups from page chrome (navigation, header, footer, sidebars),
 *   - qualifying search forms,
 *   - source spans for the stats partition.
 * Sections are built from the stream afterwards (outline.ts).
 */
import { parse } from 'parse5';
import type { SearchForm } from '../types';
import { clampCodePoints } from '../sanitize';
import {
  HTML_NS,
  attr,
  closest,
  hasAttr,
  hasRole,
  isElement,
  isText,
  textOf,
  tokens,
  walk,
  type P5Element,
  type P5Node,
} from './dom';
import {
  DROP_CODE,
  DROP_NONE,
  classify,
  heuristicChromeKind,
  isNavLandmark,
  landmarkKind,
  type ChromeKind,
} from './visibility';
import { BR, MAX_PRE_LINE, cleanInline, cleanText, collapse, splitLong, wrap } from './text';
import { preTracker, type PreStructure } from './pre';

/**
 * Marks a printed page break inside a preformatted text that continues in the next
 * pre. A control character: page text never contains one (cleanText removes them).
 */
const PAGE_JOIN = '\u0001';

/** Longest title or label kept in a compiled page, in code points. The renderer cuts further. */
export const MAX_TITLE = 200;
/** Indentation from nested lists stops growing here (columns), so text keeps room to wrap. */
const MAX_INDENT = 24;
const MAX_QUOTE_DEPTH = 4;
const MAX_URL_LENGTH = 2048;

export interface Block {
  readonly lines: readonly string[];
  /** Consecutive blocks of the same group (items of one list, rows of one table) get no blank line between them. */
  readonly group: number;
  /** Non-space characters of visible text, and how many of them were link text. */
  readonly chars: number;
  readonly linkChars: number;
  /** Set on a key-value data table (an infobox). */
  readonly keyValue?: { readonly caption: string };
}

export interface RawLink {
  /** Absolute http(s) URL, fragment included. */
  readonly url: string;
  /** Empty for an in-page link without text: the target section's title is used instead. */
  readonly title: string;
  /**
   * How good the title is, for choosing between duplicates: 3 link text, 2 aria-label,
   * 1 image alt or title attribute, 0 made from the URL because the page gave none.
   */
  readonly rank: number;
  /** For a link to an anchor on this same page: the anchor name. */
  readonly fragment: string | null;
}

export interface AnchorItem {
  readonly kind: 'anchor';
  readonly id: string;
  /** Stream index of the first heading inside the element that carries the id, or -1. */
  headingAt: number;
}

export type StreamItem =
  | { readonly kind: 'block'; readonly block: Block }
  | {
      readonly kind: 'heading';
      readonly level: number;
      readonly text: string;
      /** Set when the heading is, in effect, one link to another document (a teaser or a search result). */
      readonly link?: RawLink;
    }
  /** `fromHeading`: the link sat inside the heading, beside its text ("More News"). */
  | { readonly kind: 'link'; readonly link: RawLink; readonly fromHeading?: boolean }
  | AnchorItem;

export type GroupItem = { readonly kind: 'label'; readonly text: string } | { readonly kind: 'link'; readonly link: RawLink };

export interface NavGroup {
  readonly kind: ChromeKind;
  /** From aria-label or aria-labelledby; empty when the page gives none. */
  readonly label: string;
  readonly items: GroupItem[];
}

export interface FoundSearch {
  readonly title: string;
  readonly form: SearchForm;
}

export interface Extracted {
  /** The `<title>`, cleaned; empty when missing. */
  readonly title: string;
  readonly stream: readonly StreamItem[];
  readonly groups: readonly NavGroup[];
  /** Ids found in page chrome. They map to the Navigation menu. */
  readonly chromeAnchors: readonly string[];
  readonly searches: readonly FoundSearch[];
  /** `<frame src>` targets of a frameset page. */
  readonly frames: readonly RawLink[];
  readonly hasScripts: boolean;
  /** Flat [start, end) pairs of UTF-16 offsets into the source. */
  readonly codeSpans: readonly number[];
  readonly contentSpans: readonly number[];
}

// ---------------------------------------------------------------------------
// Survey: a first walk that finds the title, the base URL and the main content
// ---------------------------------------------------------------------------

interface Survey {
  title: string;
  baseHref: string | null;
  main: P5Element | null;
  layoutTables: Set<P5Element>;
  /** Lists whose items hold headings (cards, search results): rendered without markers. */
  layoutLists: Set<P5Element>;
  ids: Map<string, P5Element>;
  labelsFor: Map<string, P5Element>;
  hasScripts: boolean;
  /** Headings and page breaks inside preformatted text (see pre.ts). */
  pre: PreStructure;
}

/** Elements whose presence in a table cell makes the table a layout table. */
const LAYOUT_TRIGGERS = new Set([
  'table',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'ul',
  'ol',
  'dl',
  'pre',
  'blockquote',
  'form',
  'article',
  'section',
  'nav',
  'aside',
  'header',
  'footer',
  'main',
  'hr',
  'address',
  'figure',
]);

function survey(doc: P5Node): Survey {
  const s: Survey = {
    title: '',
    baseHref: null,
    main: null,
    layoutTables: new Set(),
    layoutLists: new Set(),
    ids: new Map(),
    labelsFor: new Map(),
    hasScripts: false,
    pre: EMPTY_PRE,
  };
  const pre = preTracker();
  let titleSeen = false;
  const articles: Array<{ el: P5Element; text: number }> = [];
  let article: { el: P5Element; text: number } | null = null;
  const tables: P5Element[] = [];
  const cellDepth: number[] = [];
  const lists: P5Element[] = [];
  const pushed = new Map<P5Element, 'table' | 'cell' | 'article' | 'list'>();

  walk(
    doc,
    (node) => {
      if (isText(node)) {
        if (article) article.text += node.value.trim().length;
        pre.text(node.value);
        return false;
      }
      if (!isElement(node)) return node.nodeName === '#document' || node.nodeName === '#document-fragment';
      const el = node;
      const tag = el.tagName;
      if (tag === 'title' && !titleSeen && el.namespaceURI === HTML_NS) {
        titleSeen = true;
        s.title = cleanInline(textOf(el, 2000));
        return false;
      }
      if (tag === 'base' && s.baseHref === null) {
        const href = attr(el, 'href');
        if (href !== undefined) s.baseHref = href;
      }
      if (tag === 'script') s.hasScripts = true;
      const dropped = classify(el).drop !== DROP_NONE;
      pre.element(el, !dropped);
      if (dropped) return false;
      const id = attr(el, 'id');
      if (id !== undefined && id !== '' && !s.ids.has(id)) s.ids.set(id, el);
      if (tag === 'label') {
        const f = attr(el, 'for');
        if (f !== undefined && !s.labelsFor.has(f)) s.labelsFor.set(f, el);
      }
      if (s.main === null && (tag === 'main' || hasRole(el, 'main'))) s.main = el;
      if (tag === 'article' && article === null) {
        article = { el, text: 0 };
        articles.push(article);
        pushed.set(el, 'article');
      }
      if (tag === 'ul' || tag === 'ol' || tag === 'menu' || tag === 'dir') {
        lists.push(el);
        pushed.set(el, 'list');
      } else if (headingLevel(tag) > 0) {
        const list = lists[lists.length - 1];
        if (list !== undefined) s.layoutLists.add(list);
      }
      if (tag === 'table') {
        const top = tables[tables.length - 1];
        if (top !== undefined && (cellDepth[cellDepth.length - 1] ?? 0) > 0) s.layoutTables.add(top);
        if (hasRole(el, 'presentation') || hasRole(el, 'none')) s.layoutTables.add(el);
        tables.push(el);
        cellDepth.push(0);
        pushed.set(el, 'table');
      } else if (tag === 'td' || tag === 'th') {
        if (tables.length > 0) {
          cellDepth[cellDepth.length - 1] = (cellDepth[cellDepth.length - 1] ?? 0) + 1;
          pushed.set(el, 'cell');
        }
      } else if (LAYOUT_TRIGGERS.has(tag)) {
        const top = tables[tables.length - 1];
        if (top !== undefined && (cellDepth[cellDepth.length - 1] ?? 0) > 0) s.layoutTables.add(top);
      }
      return true;
    },
    (node) => {
      if (!isElement(node)) return;
      pre.exit(node);
      const what = pushed.get(node);
      if (what === undefined) return;
      if (what === 'list') {
        lists.pop();
      } else if (what === 'table') {
        tables.pop();
        cellDepth.pop();
      } else if (what === 'cell') {
        cellDepth[cellDepth.length - 1] = (cellDepth[cellDepth.length - 1] ?? 1) - 1;
      } else {
        article = null;
      }
    },
  );

  if (s.main === null && articles.length > 0) {
    if (articles.length === 1) s.main = (articles[0] as { el: P5Element }).el;
    else {
      let best = articles[0] as { el: P5Element; text: number };
      let total = 0;
      for (const a of articles) {
        total += a.text;
        if (a.text > best.text) best = a;
      }
      // One article clearly dominates (two thirds of all article text): a story among teasers.
      if (best.text * 3 >= total * 2 && best.text > 0) s.main = best.el;
    }
  }
  s.pre = pre.finish();
  return s;
}

const EMPTY_PRE: PreStructure = {
  headings: new Map(),
  continuations: new Set(),
  joinsNext: new Set(),
  continues: new Set(),
  pageBreakRules: new Set(),
};

// ---------------------------------------------------------------------------
// Extraction
// ---------------------------------------------------------------------------

const BLOCK = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'body',
  'center',
  'dd',
  'details',
  'dialog',
  'dir',
  'div',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'frameset',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hgroup',
  'li',
  'listing',
  'main',
  'menu',
  'nav',
  'noframes',
  'ol',
  'p',
  'plaintext',
  'pre',
  'search',
  'section',
  'summary',
  'table',
  'tbody',
  'thead',
  'tfoot',
  'tr',
  'td',
  'th',
  'caption',
  'ul',
  'legend',
  'xmp',
]);

/** 1 to 6 for h1 to h6, 0 for anything else. */
function headingLevel(tag: string): number {
  return tag.length === 2 && tag.charCodeAt(0) === 104 && tag >= 'h1' && tag <= 'h6' ? tag.charCodeAt(1) - 48 : 0;
}
const PRE_TAGS = new Set(['pre', 'listing', 'xmp', 'plaintext']);
const LIST_TAGS = new Set(['ul', 'ol', 'menu', 'dir']);
const SECTIONING = new Set(['article', 'section', 'aside', 'nav']);

interface ListState {
  readonly ordered: boolean;
  readonly reversed: boolean;
  n: number;
  /** A layout list: its items are plain blocks, without markers or indentation. */
  readonly layout?: boolean;
}

const LAYOUT_LIST: ListState = { ordered: false, reversed: false, n: 0, layout: true };

interface Cell {
  text: string;
  readonly header: boolean;
}

interface TableState {
  readonly rows: Cell[][];
  row: Cell[] | null;
  caption: string;
  chars: number;
  linkChars: number;
}

interface GroupHandle {
  readonly kind: ChromeKind;
  readonly el: P5Element | null;
  group: NavGroup | null;
}

interface Ctx {
  readonly inMain: boolean;
  readonly inHead: boolean;
  readonly group: GroupHandle | null;
  readonly hidVis: boolean;
  readonly hidFont: boolean;
  readonly hidColor: boolean;
  readonly quote: number;
  readonly indent: number;
  /** Shared block group of the outermost list or definition list; -1 outside lists. */
  readonly listGroup: number;
  readonly sectioning: boolean;
  /** Inside a form label: its words describe a control we do not render. */
  readonly muted: boolean;
  /** Inside code, kbd, samp or pre: no backticks around nested code. */
  readonly inCode: boolean;
  readonly list: ListState | null;
  readonly table: TableState | null;
  readonly cell: Cell | null;
}

interface LinkState {
  readonly href: string;
  readonly content: boolean;
  /** Offset in the open heading's text where this link began, or -1. */
  readonly headingStart: number;
  readonly group: GroupHandle | null;
  readonly ariaLabel: string;
  readonly titleAttr: string;
  text: string;
  alt: string;
  headingText: string;
  /** The link wraps a heading and became that heading's link: it is not emitted again. */
  consumed?: boolean;
  /** `text` has a visible character (kept as a flag: `text` can grow without bound). */
  hasText?: boolean;
}

interface HeadingState {
  readonly level: number;
  text: string;
  alt: string;
  /**
   * Links inside the heading, emitted after it so they belong to its section, with
   * where their text starts and ends in `text`.
   */
  readonly links: Array<{ readonly link: RawLink; readonly start: number; readonly end: number }>;
  /** A content link that opened just before the heading and so wraps it (a teaser card). */
  readonly wrappedBy: LinkState | null;
  /** Anchors met inside the heading (`<h2><a id="x">`): they name its section. */
  readonly anchors: AnchorItem[];
  /** Text that continues the heading on later lines (a heading span run in a pre). */
  readonly suffix?: string;
}

interface FormState {
  readonly el: P5Element;
  readonly text: P5Element[];
  readonly fixed: Array<[string, string]>;
  submit: P5Element | null;
  bad: boolean;
}

interface Frame {
  readonly el: P5Element | null;
  readonly prev: Ctx;
  link?: LinkState;
  heading?: HeadingState;
  form?: FormState;
  table?: TableState;
  cell?: Cell;
  row?: boolean;
  ownPre?: boolean;
  anchor?: { item: AnchorItem; headings: number };
  wrapEnd?: string;
  li?: boolean;
  cardTitleFrom?: number;
  chip?: boolean;
}

const INITIAL: Ctx = {
  inMain: false,
  inHead: false,
  group: null,
  hidVis: false,
  hidFont: false,
  hidColor: false,
  quote: 0,
  indent: 0,
  listGroup: -1,
  sectioning: false,
  muted: false,
  inCode: false,
  list: null,
  table: null,
  cell: null,
};

/** Lines of a preformatted text, its printed pages joined (see PAGE_JOIN). */
function joinPages(text: string): string[] {
  const out: string[] = [];
  let first = true;
  for (const page of text.split(PAGE_JOIN)) {
    const lines = page.split('\n').map((l) => l.replace(/[\f\r]/g, '').trimEnd());
    if (!first) {
      // The blank lines around a page break are padding. The paragraph runs on across
      // the break when the next page starts in lower case or further indented (a
      // hanging indent), or the last line ended on a comma or a hyphen; otherwise a
      // paragraph ended there.
      while (out.length > 0 && out[out.length - 1] === '') out.pop();
      let a = 0;
      while (a < lines.length && lines[a] === '') a++;
      lines.splice(0, a);
      const last = out[out.length - 1];
      const next = lines[0];
      const indent = (l: string): number => l.length - l.trimStart().length;
      const runsOn = (l: string, n: string): boolean => /^\s*\p{Ll}/u.test(n) || /[,-]$/.test(l) || indent(n) > indent(l);
      if (last !== undefined && next !== undefined && !runsOn(last, next)) out.push('');
    }
    first = false;
    for (const l of lines) out.push(l);
  }
  return out;
}

function visibleLength(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c !== 32 && c !== 9 && c !== 10 && c !== 12 && c !== 13) n++;
  }
  return n;
}

function parseURL(input: string, base: URL | null): URL | null {
  try {
    const u = base ? new URL(input, base) : new URL(input);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.href.length > MAX_URL_LENGTH) return null;
    return u;
  } catch {
    return null;
  }
}

function withoutHash(u: URL): string {
  const i = u.href.indexOf('#');
  return i < 0 ? u.href : u.href.slice(0, i);
}

/** A readable title made from a URL: host and decoded path. */
export function urlTitle(u: URL): string {
  let path = u.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // keep the encoded path
  }
  return cleanInline(u.hostname + (path === '/' ? '' : path));
}

export function extract(html: string, baseUrl: string): Extracted {
  const doc = parse(html, { sourceCodeLocationInfo: true }) as unknown as P5Node;
  const sv = survey(doc);
  const pageUrl = parseURL(baseUrl, null);
  const pageKey = pageUrl ? withoutHash(pageUrl) : null;
  const base = (sv.baseHref !== null ? parseURL(sv.baseHref.trim(), pageUrl) : null) ?? pageUrl;
  const mainEl = sv.main;
  const mainMode = mainEl !== null;

  const stream: StreamItem[] = [];
  const groups: NavGroup[] = [];
  const chromeAnchors: string[] = [];
  const searches: FoundSearch[] = [];
  const searchKeys = new Set<string>();
  const frames: RawLink[] = [];
  const codeSpans: number[] = [];
  const contentSpans: number[] = [];
  const otherLinks: GroupHandle = { kind: 'other', el: null, group: null };

  let ctx = INITIAL;
  const stack: Frame[] = [];
  let inline: string[] = [];
  let chars = 0;
  let linkChars = 0;
  let preBuf: string | null = null;
  /** A pre ended at a printed page break: its text goes on in the next pre. */
  let preCarry = false;
  let pendingMarker: { text: string; indent: number } | null = null;
  let link: LinkState | null = null;
  let heading: HeadingState | null = null;
  const forms: FormState[] = [];
  let headingCount = 0;
  /** A chip (see isChip) has just closed, with nothing after it yet. */
  let chipEnd = false;
  /** A chip opened right after another one: its first text gets a space in front. */
  let chipGap = false;
  const headingIndices: number[] = [];
  let nextGroup = 0;

  const span = (list: number[], node: P5Node): void => {
    const loc = (node as { sourceCodeLocation?: { startOffset: number; endOffset: number } | null }).sourceCodeLocation;
    if (loc && loc.endOffset > loc.startOffset) list.push(loc.startOffset, loc.endOffset);
  };

  const attrSpans = (el: P5Element): void => {
    const locs = el.sourceCodeLocation?.attrs;
    if (!locs) return;
    for (const a of el.attrs) {
      if (a.name === 'style' || a.name.startsWith('on')) {
        if (!Object.hasOwn(locs, a.name)) continue;
        const l = locs[a.name];
        if (l && l.endOffset > l.startOffset) codeSpans.push(l.startOffset, l.endOffset);
      }
    }
  };

  const invisible = (): boolean => ctx.hidVis || ctx.hidFont || ctx.hidColor;
  const blockGroup = (): number => (ctx.listGroup >= 0 ? ctx.listGroup : nextGroup++);
  const quotePrefix = (): string => '> '.repeat(Math.min(ctx.quote, MAX_QUOTE_DEPTH));

  const groupPush = (handle: GroupHandle | null, item: GroupItem): void => {
    const h = handle ?? otherLinks;
    if (h.group === null) {
      let label = '';
      if (h.el) {
        label = cleanInline(attr(h.el, 'aria-label') ?? '');
        const by = attr(h.el, 'aria-labelledby');
        if (label === '' && by !== undefined) {
          label = cleanInline(
            by
              .split(/\s+/)
              .map((id) => {
                const target = sv.ids.get(id);
                return target ? textOf(target, 200) : '';
              })
              .join(' '),
          );
        }
      }
      h.group = { kind: h.kind, label: clampCodePoints(label, MAX_TITLE), items: [] };
      groups.push(h.group);
    }
    h.group.items.push(item);
  };

  const sink = (s: string, fromLink: boolean): void => {
    if (heading) {
      heading.text += s;
      return;
    }
    const n = visibleLength(s);
    if (ctx.cell && ctx.table) {
      ctx.cell.text += s;
      ctx.table.chars += n;
      if (fromLink) ctx.table.linkChars += n;
      return;
    }
    chars += n;
    if (fromLink) linkChars += n;
    if (preBuf !== null) preBuf += s;
    else inline.push(s);
  };

  const pushBlock = (lines: string[], blockChars: number, blockLinkChars: number, keyValue?: { caption: string }): void => {
    if (lines.length === 0) return;
    const block: Block = keyValue
      ? { lines, group: blockGroup(), chars: blockChars, linkChars: blockLinkChars, keyValue }
      : { lines, group: blockGroup(), chars: blockChars, linkChars: blockLinkChars };
    stream.push({ kind: 'block', block });
  };

  const flush = (): void => {
    if (inline.length === 0) return;
    const joined = inline.join('');
    inline = [];
    const blockChars = chars;
    const blockLinkChars = linkChars;
    chars = 0;
    linkChars = 0;
    const segments = joined.split(BR).map((s) => collapse(s).trim());
    if (segments.every((s) => s === '')) return;
    const q = quotePrefix();
    const indent = Math.min(ctx.indent, MAX_INDENT);
    let first = q + ' '.repeat(indent);
    let rest = first;
    if (pendingMarker) {
      const mi = Math.min(pendingMarker.indent, MAX_INDENT);
      first = q + ' '.repeat(mi) + pendingMarker.text;
      rest = q + ' '.repeat(mi + pendingMarker.text.length);
      pendingMarker = null;
    }
    const lines: string[] = [];
    let blank = false;
    let isFirst = true;
    for (const seg of segments) {
      if (seg === '') {
        if (lines.length > 0) blank = true;
        continue;
      }
      if (blank) {
        lines.push(q.trimEnd());
        blank = false;
      }
      lines.push(...wrap(seg, isFirst ? first : rest, rest));
      isFirst = false;
    }
    pushBlock(lines, blockChars, blockLinkChars);
  };

  const flushPre = (): void => {
    const text = preBuf ?? '';
    preBuf = null;
    const blockChars = chars;
    const blockLinkChars = linkChars;
    chars = 0;
    linkChars = 0;
    pendingMarker = null;
    const raw = joinPages(text);
    let a = 0;
    let b = raw.length;
    while (a < b && raw[a] === '') a++;
    while (b > a && raw[b - 1] === '') b--;
    if (a === b) return;
    const prefix = quotePrefix() + ' '.repeat(Math.min(ctx.indent, MAX_INDENT));
    const room = MAX_PRE_LINE - prefix.length;
    const lines: string[] = [];
    for (let i = a; i < b; i++) {
      const l = raw[i] as string;
      if (l === '') lines.push(prefix.trimEnd());
      else for (const chunk of splitLong(l, room)) lines.push(prefix + chunk);
    }
    pushBlock(lines, blockChars, blockLinkChars);
  };

  const finishTable = (t: TableState): void => {
    pendingMarker = null;
    const rows = t.rows.filter((r) => r.some((c) => c.text !== ''));
    if (rows.length === 0 && t.caption === '') return;
    let kvRows = 0;
    for (const r of rows) {
      if (r.length === 2 && (r[0] as Cell).header && (r[0] as Cell).text !== '' && (r[1] as Cell).text !== '') kvRows++;
    }
    const keyValue = kvRows >= 2 && kvRows * 10 >= rows.length * 6;
    const prefix = quotePrefix() + ' '.repeat(Math.min(ctx.indent, MAX_INDENT));
    const lines: string[] = [];
    if (t.caption !== '') lines.push(...wrap(t.caption, prefix, prefix));
    for (const r of rows) {
      let text: string;
      const c0 = r[0] as Cell;
      if (keyValue && r.length === 2 && c0.header && c0.text !== '') {
        text = `${c0.text.replace(/\s*:$/, '')}: ${(r[1] as Cell).text}`;
      } else {
        text = r.map((c) => c.text).join(' | ');
      }
      lines.push(...wrap(text, prefix, prefix + '  '));
    }
    pushBlock(lines, t.chars, t.linkChars, keyValue ? { caption: t.caption } : undefined);
  };

  const finishHeading = (h: HeadingState): void => {
    const raw = h.text;
    let firstVisible = -1;
    for (let i = 0; i < raw.length; i++) {
      const c = raw.charCodeAt(i);
      if (c !== 32 && c !== 9 && c !== 10 && c !== 12 && c !== 13) {
        firstVisible = i;
        break;
      }
    }
    // Links at the end of a heading ("News" then "More News") are not part of its
    // title: they become links of its section. The heading's first words always stay.
    let cut = raw.length;
    let kept = h.links.length;
    for (let i = h.links.length - 1; i >= 0; i--) {
      const x = h.links[i] as (typeof h.links)[number];
      if (firstVisible < 0 || x.start <= firstVisible) break;
      if (visibleLength(raw.slice(x.end, cut)) > 0) break;
      cut = x.start;
      kept = i;
    }
    // A title that is, in effect, one link to another document (a teaser card, a search
    // result): the link holds at least nine tenths of it, or all its letters and digits.
    let whole: RawLink | undefined;
    const outbound = h.links.slice(0, kept).filter((x) => x.link.fragment === null);
    if (outbound.length === 1) {
      const only = outbound[0] as (typeof outbound)[number];
      const inLink = visibleLength(raw.slice(only.start, only.end));
      const total = visibleLength(raw.slice(0, cut));
      const outside = raw.slice(0, only.start) + raw.slice(only.end, cut);
      if (inLink > 0 && (inLink * 10 >= total * 9 || !/[\p{L}\p{N}]/u.test(outside))) whole = only.link;
    }
    // Clamp first: the permalink pattern below must never see unbounded text.
    const own = h.suffix ? raw.slice(0, cut) + ' ' + h.suffix : raw.slice(0, cut);
    let text = clampCodePoints(cleanInline(own), MAX_TITLE * 2)
      .replace(/(?:\s*(?:[¶§#]|\u{1F517}|\[\s*edit\s*\]))+$/iu, '')
      .trim();
    if (text === '') text = h.alt;
    if (text !== '' && whole === undefined && h.wrappedBy !== null) {
      const r = resolveLink(h.wrappedBy.href);
      if (r !== null && r !== 'self' && r.fragment === null) {
        whole = { url: r.url.href, title: clampCodePoints(text, MAX_TITLE), rank: 3, fragment: null };
        h.wrappedBy.consumed = true;
      }
    }
    if (text !== '') {
      text = clampCodePoints(text, MAX_TITLE);
      for (const a of h.anchors) a.headingAt = stream.length;
      headingIndices.push(stream.length);
      stream.push(whole ? { kind: 'heading', level: h.level, text, link: whole } : { kind: 'heading', level: h.level, text });
      headingCount++;
      if (link && link.headingText === '') link.headingText = text;
    }
    for (const x of h.links) {
      if (x.link === whole && text !== '') continue;
      stream.push({ kind: 'link', link: x.link, fromHeading: true });
    }
  };

  const resolveLink = (href: string): { url: URL; fragment: string | null } | 'self' | null => {
    const u = parseURL(href.trim(), base);
    if (!u) return null;
    if (pageKey !== null && withoutHash(u) === pageKey) {
      const hash = u.hash.slice(1);
      if (hash === '') return 'self';
      let fragment = hash;
      try {
        fragment = decodeURIComponent(hash);
      } catch {
        // keep it encoded
      }
      return { url: u, fragment };
    }
    return { url: u, fragment: null };
  };

  const finishLink = (l: LinkState): void => {
    if (l.consumed) return;
    const r = resolveLink(l.href);
    if (r === null || r === 'self') return;
    const candidates: Array<[string, number]> = [
      [l.headingText, 3],
      [l.text, 3],
      [l.ariaLabel, 2],
      [l.alt, 1],
      [l.titleAttr, 1],
    ];
    let title = '';
    let rank = 0;
    for (const [c, r2] of candidates) {
      const t = cleanInline(c);
      if (t !== '') {
        title = t;
        rank = r2;
        break;
      }
    }
    if (title === '' && r.fragment === null) title = urlTitle(r.url);
    const raw: RawLink = { url: r.url.href, title: clampCodePoints(title, MAX_TITLE), rank, fragment: r.fragment };
    if (l.content && heading !== null && l.headingStart >= 0) {
      // "[edit]" links beside section headings are for editors, never for readers.
      if (!/^\[?\s*edit(?: source)?\s*\]?$/i.test(title)) heading.links.push({ link: raw, start: l.headingStart, end: heading.text.length });
    } else if (l.content) stream.push({ kind: 'link', link: raw });
    else groupPush(l.group, { kind: 'link', link: raw });
  };

  const isHiddenControl = (el: P5Element): boolean => classifyControl(el);

  const onControl = (el: P5Element): void => {
    const form = forms[forms.length - 1];
    if (!form) return;
    if (attr(el, 'form') !== undefined || hasAttr(el, 'disabled')) return;
    const tag = el.tagName;
    const name = attr(el, 'name') ?? '';
    if (tag === 'input') {
      const type = (attr(el, 'type') ?? 'text').trim().toLowerCase();
      if (type === 'hidden') {
        if (name !== '') form.fixed.push([name, attr(el, 'value') ?? '']);
        return;
      }
      if (type === 'submit' || type === 'image') {
        if (form.submit === null) form.submit = el;
        return;
      }
      if (type === 'reset' || type === 'button') return;
      const textLike = type === 'text' || type === 'search' || type === '' || !KNOWN_INPUT_TYPES.has(type);
      if (isHiddenControl(el) || invisible()) {
        // Out of sight but still submitted: a fixed field (honeypot fields stay empty).
        if (textLike && name !== '') form.fixed.push([name, attr(el, 'value') ?? '']);
        return;
      }
      if (textLike) form.text.push(el);
      else form.bad = true;
      return;
    }
    if (tag === 'button') {
      const type = (attr(el, 'type') ?? 'submit').trim().toLowerCase();
      if (type === 'submit' && form.submit === null) form.submit = el;
      return;
    }
    // select, textarea: something the user would have to fill in.
    if (!isHiddenControl(el)) form.bad = true;
  };

  const finishForm = (f: FormState): void => {
    if (f.bad || f.text.length !== 1) return;
    const input = f.text[0] as P5Element;
    const param = attr(input, 'name') ?? '';
    if (param === '') return;
    const submit = f.submit;
    const method = ((submit && attr(submit, 'formmethod')) ?? attr(f.el, 'method') ?? 'get').trim().toLowerCase();
    if (method !== 'get') return;
    const actionAttr = ((submit && attr(submit, 'formaction')) ?? attr(f.el, 'action') ?? '').trim();
    // An empty action means the document's own URL (HTML "form submission algorithm").
    const target = actionAttr === '' ? pageUrl : parseURL(actionAttr, base);
    if (!target) return;
    const url = new URL(target.href);
    url.hash = '';
    url.search = '';
    // A GET submission replaces the action's query with the form data, so the fixed
    // fields are the whole query. The default button takes part in implicit submission.
    const params = new URLSearchParams();
    for (const [k, v] of f.fixed) params.append(k, v);
    if (submit) {
      const sname = attr(submit, 'name') ?? '';
      if (sname !== '') {
        if (submit.tagName === 'input' && (attr(submit, 'type') ?? '').trim().toLowerCase() === 'image') {
          params.append(sname + '.x', '0');
          params.append(sname + '.y', '0');
        } else {
          params.append(sname, attr(submit, 'value') ?? '');
        }
      }
    }
    const query = params.toString();
    const action = url.href + (query !== '' ? '?' + query : '');
    if (action.length > MAX_URL_LENGTH) return;
    const key = action + '\n' + param;
    if (searchKeys.has(key)) return;
    searchKeys.add(key);
    searches.push({ title: searchTitle(f, input, sv), form: { action, param } });
  };

  const onImg = (el: P5Element): void => {
    const alt = cleanInline(attr(el, 'alt') ?? '');
    if (link && link.alt === '') link.alt = alt;
    if (!ctx.inMain || invisible() || alt === '') return;
    if (hasRole(el, 'presentation') || hasRole(el, 'none')) return;
    if (heading) {
      if (heading.alt === '') heading.alt = alt;
      return;
    }
    sink(` [Image: ${clampCodePoints(alt, MAX_TITLE)}] `, link !== null && link.content);
  };

  const onBr = (): void => {
    if (link) link.text += ' ';
    if (!ctx.inMain) return;
    if (heading) heading.text += ' ';
    else if (ctx.cell) ctx.cell.text += ' ';
    else if (preBuf !== null) preBuf += '\n';
    else inline.push(BR);
  };

  const onText = (value: string, node: P5Node): void => {
    chipEnd = false;
    if (ctx.inHead) return;
    if (invisible()) {
      span(codeSpans, node);
      return;
    }
    if (preCarry && visibleLength(value) > 0) {
      preCarry = false;
      flushPre();
    }
    let t = cleanText(value);
    if (chipGap && t !== '') {
      chipGap = false;
      // No space before text that starts with one or with closing punctuation.
      if (!NO_GAP_BEFORE.test(t)) t = ' ' + t;
    }
    if (link) {
      link.text += t;
      if (!link.hasText && visibleLength(t) > 0) link.hasText = true;
    }
    if (!ctx.inMain || ctx.muted) return;
    if (ctx.table && !ctx.cell) return; // stray whitespace between rows
    if (visibleLength(t) > 0) span(contentSpans, node);
    sink(t, link !== null && link.content);
  };

  const enter = (node: P5Node): boolean => {
    if (isText(node)) {
      onText(node.value, node);
      return false;
    }
    if (!isElement(node)) {
      if (node.nodeName === '#comment') {
        span(codeSpans, node);
        return false;
      }
      if (node.nodeName === '#document' || node.nodeName === '#document-fragment') {
        stack.push({ el: null, prev: ctx });
        return true;
      }
      return false;
    }
    const el = node;
    const tag = el.tagName;
    if (preCarry && !sv.pre.continues.has(el) && !sv.pre.pageBreakRules.has(el)) {
      // Not the page break the survey saw: the text so far ends here.
      preCarry = false;
      flushPre();
    }

    // Form controls first: hidden inputs are read even when styled out of sight.
    if (tag === 'input' || tag === 'select' || tag === 'textarea' || tag === 'button') {
      attrSpans(el);
      if (!ctx.inHead) onControl(el);
      return false;
    }
    if (tag === 'frame') {
      const src = attr(el, 'src');
      const r = src !== undefined ? resolveLink(src) : null;
      if (r !== null && r !== 'self' && r.fragment === null) {
        const title = cleanInline(attr(el, 'title') ?? '') || cleanInline(attr(el, 'name') ?? '');
        frames.push({ url: r.url.href, title: title || urlTitle(r.url), rank: title === '' ? 0 : 1, fragment: null });
      }
      return false;
    }

    if (tag === 'svg' && link !== null && link.alt === '') {
      // An icon-only link: the icon's accessible name is the best title left.
      const titleEl = el.childNodes.find((k) => isElement(k) && k.tagName === 'title');
      link.alt = cleanInline(attr(el, 'aria-label') ?? (titleEl ? textOf(titleEl, 200) : ''));
    }
    const c = classify(el);
    if (c.drop === DROP_CODE) {
      span(codeSpans, el);
      return false;
    }
    if (c.drop !== DROP_NONE) return false;
    attrSpans(el);
    if (preBuf !== null && tag === 'span') {
      // Printed page headers and footers: boilerplate, not text.
      if (tokens(el, 'class').includes('grey')) return false;
      // The next line of a heading: its text is already in the heading.
      if (sv.pre.continuations.has(el)) {
        walk(
          el,
          (n) => {
            if (isText(n) && visibleLength(n.value) > 0) span(contentSpans, n);
            return !isText(n);
          },
          () => {},
        );
        return false;
      }
    }

    if (tag === 'head') {
      stack.push({ el, prev: ctx });
      ctx = { ...ctx, inHead: true };
      return true;
    }
    if (ctx.inHead) {
      stack.push({ el, prev: ctx });
      return true;
    }
    if (tag === 'img') {
      onImg(el);
      return false;
    }
    if (tag === 'br') {
      onBr();
      return false;
    }
    if (tag === 'wbr') return false;
    if (tag === 'hr') {
      if (sv.pre.pageBreakRules.has(el)) return false;
      if (ctx.inMain && !ctx.cell) flush();
      return false;
    }
    if (tag === 'math') {
      const alt = cleanInline(attr(el, 'alttext') ?? '');
      if (alt !== '') {
        if (link) {
          link.text += ' ' + alt + ' ';
          link.hasText = true;
        }
        if (ctx.inMain && !invisible()) sink(' ' + alt + ' ', link !== null && link.content);
        return false;
      }
    }

    const frame: Frame = { el, prev: ctx };
    // Two chips side by side with nothing between them in the source (a byline built
    // from spans, a row of links) are laid apart by CSS: give them a space.
    if (isChip(el) && !ctx.inCode && preBuf === null) {
      if (chipEnd) chipGap = true;
      frame.chip = true;
    }
    chipEnd = false;
    let next = ctx;
    const set = (patch: Partial<Ctx>): void => {
      next = { ...next, ...patch };
    };

    if (c.vis !== undefined || c.font !== undefined || c.color !== undefined) {
      set({ hidVis: c.vis ?? next.hidVis, hidFont: c.font ?? next.hidFont, hidColor: c.color ?? next.hidColor });
    }

    // Regions: main content versus chrome.
    if (el === mainEl) set({ inMain: true });
    else if (tag === 'body' && !mainMode) set({ inMain: true });
    else {
      const kind = chromeKind(el, ctx, mainMode);
      if (kind !== null) set({ inMain: false, group: { kind, el, group: null } });
    }
    if (SECTIONING.has(tag) && !ctx.sectioning) set({ sectioning: true });
    if (tag === 'label' && !ctx.muted) set({ muted: true });
    if ((tag === 'code' || tag === 'kbd' || tag === 'samp' || PRE_TAGS.has(tag)) && !ctx.inCode) set({ inCode: true });

    const content = next.inMain;
    const inCell = ctx.cell !== null;

    if (content && !inCell && BLOCK.has(tag)) flush();
    else if (content && inCell && BLOCK.has(tag)) sink(' ', false);

    // Anchors.
    const id = attr(el, 'id');
    const name = tag === 'a' ? attr(el, 'name') : undefined;
    for (const a of [id, name]) {
      if (a === undefined || a === '') continue;
      if (content) {
        const item: AnchorItem = { kind: 'anchor', id: a, headingAt: -1 };
        stream.push(item);
        frame.anchor = { item, headings: headingCount };
        if (heading !== null) heading.anchors.push(item);
      } else if (!ctx.inHead) {
        chromeAnchors.push(a);
      }
    }

    if (content && !inCell) {
      if (PRE_TAGS.has(tag)) {
        if (preBuf === null) {
          preBuf = '';
          frame.ownPre = true;
        } else if (preCarry && sv.pre.continues.has(el)) {
          preCarry = false;
          preBuf += PAGE_JOIN;
          frame.ownPre = true;
        }
      } else if (tag === 'span' && preBuf !== null && heading === null && link === null && sv.pre.headings.has(el)) {
        // A heading marked in preformatted text: the text so far belongs before it.
        const ph = sv.pre.headings.get(el) as { level: number; suffix: string };
        flushPre();
        preBuf = '';
        heading = { level: ph.level, text: '', alt: '', links: [], wrappedBy: null, anchors: [], suffix: ph.suffix };
        frame.heading = heading;
      } else if (tag === 'blockquote') {
        set({ quote: next.quote + 1 });
      } else if (LIST_TAGS.has(tag) && sv.layoutLists.has(el)) {
        set({ list: LAYOUT_LIST });
      } else if (LIST_TAGS.has(tag)) {
        const ordered = tag === 'ol';
        const start = Number.parseInt(attr(el, 'start') ?? '', 10);
        const reversed = ordered && hasAttr(el, 'reversed');
        let n = Number.isFinite(start) ? start : 1;
        if (reversed && !Number.isFinite(start)) n = el.childNodes.filter((k) => isElement(k) && k.tagName === 'li').length;
        set({
          list: { ordered, reversed, n },
          listGroup: next.listGroup >= 0 ? next.listGroup : nextGroup++,
        });
      } else if (tag === 'li' && next.list?.layout) {
        // An item of a layout list is a plain block.
      } else if (tag === 'li') {
        const list = next.list ?? { ordered: false, reversed: false, n: 1 };
        const value = Number.parseInt(attr(el, 'value') ?? '', 10);
        if (list.ordered && Number.isFinite(value)) list.n = value;
        const marker = list.ordered ? `${list.n}. ` : '- ';
        list.n += list.reversed ? -1 : 1;
        pendingMarker = { text: marker, indent: next.indent };
        frame.li = true;
        set({ indent: next.indent + marker.length, listGroup: next.listGroup >= 0 ? next.listGroup : nextGroup++ });
      } else if (tag === 'dl') {
        set({ listGroup: next.listGroup >= 0 ? next.listGroup : nextGroup++ });
      } else if (tag === 'dd') {
        set({ indent: next.indent + 2 });
      } else if (tag === 'table' && !sv.layoutTables.has(el)) {
        const t: TableState = { rows: [], row: null, caption: '', chars: 0, linkChars: 0 };
        frame.table = t;
        set({ table: t, cell: null });
      } else if (headingLevel(tag) > 0 && heading === null) {
        if (link !== null && link.content && link.hasText === true) {
          // A heading in the middle of a link's text names the link and reads as a line
          // of text, but it does not open a section.
          frame.cardTitleFrom = link.text.length;
        } else {
          // A link that starts with the heading (<a><h3>Title</h3>...</a>) is a card
          // whose title is the heading: the same as <h3><a>Title</a></h3>.
          heading = { level: headingLevel(tag), text: '', alt: '', links: [], wrappedBy: link?.content ? link : null, anchors: [] };
          frame.heading = heading;
        }
      }
    }
    if (content && next.table && !inCell) {
      const t = next.table;
      if (tag === 'tr') {
        t.row = [];
        t.rows.push(t.row);
        frame.row = true;
      } else if (tag === 'td' || tag === 'th') {
        const cell: Cell = { text: '', header: tag === 'th' };
        frame.cell = cell;
        set({ cell });
      } else if (tag === 'caption') {
        const cell: Cell = { text: '', header: false };
        frame.cell = cell;
        set({ cell });
      }
    }

    // Labels inside chrome: a heading or summary names the links that follow it.
    if (!next.inMain && next.group && (headingLevel(tag) > 0 || tag === 'summary')) {
      const text = clampCodePoints(cleanInline(textOf(el, 300, 100)), MAX_TITLE);
      if (text !== '') groupPush(next.group, { kind: 'label', text });
    }

    if (tag === 'a' && link === null) {
      const href = attr(el, 'href');
      if (href !== undefined && !(next.hidVis || next.hidFont || next.hidColor)) {
        link = {
          href,
          content: next.inMain,
          headingStart: heading !== null ? heading.text.length : -1,
          group: next.group,
          ariaLabel: attr(el, 'aria-label') ?? '',
          titleAttr: attr(el, 'title') ?? '',
          text: '',
          alt: '',
          headingText: '',
        };
        frame.link = link;
      }
    }
    if (tag === 'form') {
      const f: FormState = { el, text: [], fixed: [], submit: null, bad: false };
      forms.push(f);
      frame.form = f;
    }

    if (next.inMain && heading === null && preBuf === null) {
      if (tag === 'q') {
        sink('“', false);
        frame.wrapEnd = '”';
      } else if ((tag === 'code' || tag === 'kbd' || tag === 'samp') && !ctx.inCode) {
        sink('`', false);
        frame.wrapEnd = '`';
      } else if (tag === 'rt') {
        sink('(', false);
        frame.wrapEnd = ')';
      }
    }

    stack.push(frame);
    ctx = next;
    return true;
  };

  const exit = (): void => {
    const frame = stack.pop();
    if (!frame) return;
    chipEnd = frame.chip === true;
    // A chip with no text of its own (an icon) passes the gap on to the next chip.
    if (chipEnd) chipGap = false;
    const el = frame.el;
    if (el !== null && !ctx.inHead) {
      const tag = el.tagName;
      if (frame.wrapEnd !== undefined) sink(frame.wrapEnd, false);
      if (frame.link && link === frame.link) {
        finishLink(frame.link);
        link = null;
      }
      if (frame.heading && heading === frame.heading) {
        heading = null;
        finishHeading(frame.heading);
      }
      if (frame.cardTitleFrom !== undefined && link !== null && link.headingText === '') {
        link.headingText = link.text.slice(frame.cardTitleFrom);
      }
      if (frame.cell && ctx.table) {
        const t = ctx.table;
        const text = collapse(frame.cell.text).trim();
        if (tag === 'caption') t.caption = text;
        else {
          frame.cell.text = text;
          if (t.row === null) {
            t.row = [];
            t.rows.push(t.row);
          }
          t.row.push(frame.cell);
        }
      }
      if (frame.row && ctx.table) ctx.table.row = null;
      if (frame.table) finishTable(frame.table);
      else if (frame.ownPre) {
        if (sv.pre.joinsNext.has(el) && preBuf !== null) preCarry = true;
        else flushPre();
      }
      else if (ctx.inMain && !frame.prev.cell && BLOCK.has(tag)) flush();
      if (frame.li) pendingMarker = null;
      if (frame.form) {
        forms.pop();
        finishForm(frame.form);
      }
      if (frame.anchor && headingCount > frame.anchor.headings) {
        // The element holds a heading: the id names that section, not the text before it.
        frame.anchor.item.headingAt = headingIndices[frame.anchor.headings] ?? -1;
      }
    }
    ctx = frame.prev;
  };

  walk(doc, enter, exit);
  if (preBuf !== null) flushPre();
  flush();

  return {
    title: clampCodePoints(sv.title, MAX_TITLE),
    stream,
    groups,
    chromeAnchors,
    searches,
    frames,
    hasScripts: sv.hasScripts,
    codeSpans,
    contentSpans,
  };
}

/** Text that needs no space in front even after a chip. */
const NO_GAP_BEFORE = /^[\s,.;:!?)\]}%'\u{2019}\u{201D}\u{2026}\u{3001}\u{3002}\u{FF0C}\u{FF0E}\u{FF1A}\u{FF1B}\u{FF01}\u{FF1F}\u{FF09}\u{300D}\u{300F}\u{3011}]/u;

/**
 * A chip: an inline element that pages lay out as a separate unit with CSS, so two of
 * them touching in the source still read as two words. Links, `time`, and spans that
 * carry a class. Deliberately not b, i, em, strong, sub, sup, mark and the like, so
 * `H<sub>2</sub>O` stays whole; and never inside code or pre, where spans are
 * syntax highlighting.
 */
function isChip(el: P5Element): boolean {
  const tag = el.tagName;
  if (tag === 'a') return hasAttr(el, 'href');
  if (tag === 'time') return true;
  if (tag === 'span') return (attr(el, 'class') ?? '').trim() !== '';
  return false;
}

const KNOWN_INPUT_TYPES = new Set([
  'text',
  'search',
  'hidden',
  'submit',
  'image',
  'reset',
  'button',
  'checkbox',
  'radio',
  'file',
  'password',
  'email',
  'url',
  'tel',
  'number',
  'range',
  'color',
  'date',
  'datetime-local',
  'month',
  'week',
  'time',
]);

/** A control hidden by attribute or inline style (not counting the input's own type). */
function classifyControl(el: P5Element): boolean {
  if (hasAttr(el, 'hidden')) return true;
  const ariaHidden = attr(el, 'aria-hidden');
  if (ariaHidden !== undefined && ariaHidden.trim().toLowerCase() === 'true') return true;
  const style = attr(el, 'style');
  if (style !== undefined && /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(style)) return true;
  for (const t of tokens(el, 'class')) {
    if (t === 'hidden' || t === 'd-none' || t === 'sr-only' || t === 'visually-hidden' || t === 'visuallyhidden') return true;
  }
  return false;
}

function chromeKind(el: P5Element, ctx: Ctx, mainMode: boolean): ChromeKind | null {
  if (isNavLandmark(el)) return 'nav';
  if (mainMode) {
    if (!ctx.inMain) return landmarkKind(el, ctx.sectioning) ?? heuristicChromeKind(el);
    return heuristicChromeKind(el) === 'other' ? 'other' : null;
  }
  if (!ctx.inMain) return landmarkKind(el, ctx.sectioning) ?? heuristicChromeKind(el);
  if (ctx.sectioning) return heuristicChromeKind(el) === 'other' ? 'other' : null;
  return landmarkKind(el, false) ?? heuristicChromeKind(el);
}

const SEARCH_WORD = /search|find|query|look ?up/i;
/** Ancestor walks stop here, so a deeply nested page cannot make them quadratic. */
const ANCESTOR_LIMIT = 64;

function searchTitle(f: FormState, input: P5Element, sv: Survey): string {
  const candidates: string[] = [];
  candidates.push(attr(f.el, 'aria-label') ?? '');
  candidates.push(attr(input, 'aria-label') ?? '');
  const id = attr(input, 'id');
  const label = (id !== undefined ? sv.labelsFor.get(id) : undefined) ?? closest(input, 'label', ANCESTOR_LIMIT);
  // A label hidden from sight (a screen-reader-only class) is skipped like other hidden text.
  if (label && classify(label).drop !== DROP_CODE) candidates.push(textOf(label, 200));
  candidates.push(attr(input, 'placeholder') ?? '');
  candidates.push(attr(input, 'title') ?? '');
  let n = f.el.parentNode as P5Node | null;
  for (let depth = 0; n && isElement(n) && depth < ANCESTOR_LIMIT; depth++) {
    if (n.tagName === 'search' || hasRole(n, 'search')) {
      candidates.push(attr(n, 'aria-label') ?? '');
      break;
    }
    n = n.parentNode as P5Node | null;
  }
  if (f.submit) {
    candidates.push(f.submit.tagName === 'button' ? textOf(f.submit, 200) : (attr(f.submit, 'value') ?? ''));
  }
  for (const c of candidates) {
    const t = cleanInline(c);
    if (t === '') continue;
    return clampCodePoints(SEARCH_WORD.test(t) ? t : `Search: ${t}`, 100);
  }
  return 'Search';
}
