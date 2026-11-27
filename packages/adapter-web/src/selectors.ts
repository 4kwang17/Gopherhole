/**
 * The selector scheme of .kiro/steering/api.md, as pure functions.
 *
 *   empty or `/`               root menu            `@<n>`        its continuation
 *   `about`                    about document       `about@<n>`   its continuation
 *   `<host>[/<path>][?<q>]`    root menu of a page
 *   `<page>#<node>[@<n>]`      one node of a page, or its continuation
 *   `<page>#:<anchor>`         node holding an `id`, falling back to the root menu
 *   `<page>#?<param>`          search target of a type 7 item
 *   `~<id>`                    short id for a target that would pass 255 bytes
 *   `URL:<absolute url>`       external link; never fetched
 *
 * `@<n>` on the root and about documents is an addition to api.md: a token budget can
 * cut those too, and their continuations need a selector.
 */
import { LIMITS } from '@gopherhole/core';

/** Hosts the gateway serves. */
export interface SiteTable {
  /** Allowlisted hostnames, lower case, each with at least one dot. Fetched over HTTPS. */
  readonly remote: ReadonlySet<string>;
  /** Dotless pseudo-hostnames of sites served from memory. */
  readonly local: ReadonlySet<string>;
}

/** A page the gateway serves. */
export interface PageRef {
  readonly host: string;
  /** True for a site served from memory. */
  readonly local: boolean;
  /** Path and query as the WHATWG URL parser serializes them. Always starts with `/`. */
  readonly pathAndQuery: string;
}

export type PageTarget =
  | { readonly kind: 'root' }
  | { readonly kind: 'node'; readonly id: string; readonly offset: number }
  | { readonly kind: 'anchor'; readonly anchor: string }
  | { readonly kind: 'search'; readonly param: string };

export type InvalidReason = 'malformed' | 'too-long' | 'not-served';

export type ParsedSelector =
  | { readonly kind: 'root'; readonly offset: number }
  | { readonly kind: 'about'; readonly offset: number }
  | { readonly kind: 'short'; readonly id: string }
  | { readonly kind: 'external'; readonly url: string }
  | { readonly kind: 'page'; readonly page: PageRef; readonly target: PageTarget }
  | { readonly kind: 'invalid'; readonly reason: InvalidReason; readonly host?: string };

export type ValidSelector = Exclude<ParsedSelector, { kind: 'invalid' }>;

/**
 * Longest selector accepted as input or kept as the target of a short id. Wire
 * selectors stay within `LIMITS.selectorBytes`; longer ones live only in the table.
 */
export const MAX_TARGET_BYTES = 8192;

/** Largest continuation offset accepted. Far beyond any real page. */
const MAX_OFFSET = 1_000_000_000;

const NODE_ID = /^[a-z0-9][a-z0-9.-]*$/;
const FORBIDDEN = /[\t\r\n\0]/;

export function utf8Bytes(text: string): number {
  return Buffer.byteLength(text, 'utf8');
}

/** True when the string may go on the wire as a selector. */
export function isWireSafe(selector: string): boolean {
  return !FORBIDDEN.test(selector) && utf8Bytes(selector) <= LIMITS.selectorBytes;
}

/** Replaces lone surrogates, which `encodeURIComponent` refuses, with U+FFFD. */
export function wellFormed(text: string): string {
  return text.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '�');
}

function parseOffset(digits: string | undefined): number | null {
  if (digits === undefined) return 0;
  const n = Number(digits);
  return Number.isSafeInteger(n) && n <= MAX_OFFSET ? n : null;
}

/** The fragment as the URL parser would encode it, so typed and minted anchors agree. */
export function canonicalAnchor(anchor: string): string {
  try {
    return new URL(`https://anchor.invalid/#${anchor}`).hash.slice(1);
  } catch {
    return '';
  }
}

function decodeParam(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * Parses a selector. Never throws. A page selector is valid only when its host is in
 * `sites`; the URL it names is then `https://<host><pathAndQuery>` and nothing else.
 */
export function parseSelector(raw: string, sites: SiteTable): ParsedSelector {
  if (typeof raw !== 'string') return { kind: 'invalid', reason: 'malformed' };
  if (utf8Bytes(raw) > MAX_TARGET_BYTES) return { kind: 'invalid', reason: 'too-long' };
  if (FORBIDDEN.test(raw)) return { kind: 'invalid', reason: 'malformed' };

  const s = raw.replace(/^\/+/, '');
  if (s === '') return { kind: 'root', offset: 0 };

  const builtin = /^(about)?@(\d+)$/.exec(s);
  if (builtin) {
    const offset = parseOffset(builtin[2]);
    if (offset === null) return { kind: 'invalid', reason: 'malformed' };
    return builtin[1] ? { kind: 'about', offset } : { kind: 'root', offset };
  }
  if (s === 'about') return { kind: 'about', offset: 0 };
  if (s.startsWith('~')) {
    const id = s.slice(1);
    return /^[A-Za-z0-9_-]{1,64}$/.test(id) ? { kind: 'short', id } : { kind: 'invalid', reason: 'malformed' };
  }
  if (s.startsWith('URL:')) return { kind: 'external', url: s.slice(4) };

  const hashAt = s.indexOf('#');
  const pagePart = hashAt < 0 ? s : s.slice(0, hashAt);
  const fragment = hashAt < 0 ? null : s.slice(hashAt + 1);

  // The host runs to the first `/`, `?` or `\` (the URL parser reads `\` as `/`).
  const hostRaw = /^[^/?\\]*/.exec(pagePart)?.[0] ?? '';
  const host = hostRaw.toLowerCase();
  if (host === '') return { kind: 'invalid', reason: 'malformed' };
  const local = sites.local.has(host);
  if (!local && !sites.remote.has(host)) return { kind: 'invalid', reason: 'not-served', host };

  const page = pageFromUrlString(`https://${host}${pagePart.slice(hostRaw.length)}`, host, local);
  if (page === null) return { kind: 'invalid', reason: 'malformed' };

  const target = parseTarget(fragment);
  if (target === null) return { kind: 'invalid', reason: 'malformed' };
  return { kind: 'page', page, target };
}

function pageFromUrlString(text: string, host: string, local: boolean): PageRef | null {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  // Belt and braces: the URL must name exactly the checked host, on the default port.
  if (url.protocol !== 'https:' || url.hostname !== host || url.port !== '' || url.username !== '' || url.password !== '') {
    return null;
  }
  return { host, local, pathAndQuery: url.pathname + url.search };
}

function parseTarget(fragment: string | null): PageTarget | null {
  if (fragment === null || fragment === '') return { kind: 'root' };
  if (fragment.startsWith(':')) {
    const anchor = canonicalAnchor(fragment.slice(1));
    return anchor === '' ? { kind: 'root' } : { kind: 'anchor', anchor };
  }
  if (fragment.startsWith('?')) {
    const param = decodeParam(fragment.slice(1));
    return param === '' ? null : { kind: 'search', param };
  }
  const m = /^([^@]*)(?:@(\d+))?$/.exec(fragment);
  if (m && NODE_ID.test(m[1] as string)) {
    const offset = parseOffset(m[2]);
    return offset === null ? null : { kind: 'node', id: m[1] as string, offset };
  }
  // Tolerance for a pasted URL fragment such as `#History`: read it as an anchor.
  const anchor = canonicalAnchor(fragment);
  return anchor === '' ? { kind: 'root' } : { kind: 'anchor', anchor };
}

/** `https://<host><pathAndQuery>`. */
export function pageUrl(page: PageRef): string {
  return `https://${page.host}${page.pathAndQuery}`;
}

export function formatPage(page: PageRef): string {
  return page.pathAndQuery === '/' ? page.host : page.host + page.pathAndQuery;
}

function formatTarget(target: PageTarget): string {
  switch (target.kind) {
    case 'root':
      return '';
    case 'node':
      return `#${target.id}${target.offset > 0 ? `@${target.offset}` : ''}`;
    case 'anchor':
      return `#:${target.anchor}`;
    case 'search':
      return `#?${encodeURIComponent(wellFormed(target.param))}`;
  }
}

/** The canonical, possibly over-long, form of a selector. `parseSelector` reads it back. */
export function formatSelector(selector: ValidSelector): string {
  switch (selector.kind) {
    case 'root':
      return selector.offset > 0 ? `@${selector.offset}` : '';
    case 'about':
      return selector.offset > 0 ? `about@${selector.offset}` : 'about';
    case 'short':
      return `~${selector.id}`;
    case 'external':
      return `URL:${selector.url}`;
    case 'page':
      return formatPage(selector.page) + formatTarget(selector.target);
  }
}

/**
 * Maps an http(s) URL to the page it names, when the gateway serves it. `http:` is
 * upgraded to HTTPS. Refuses credentials and non-default ports.
 * `fragment` is the URL's fragment without `#`, already percent-encoded.
 */
export function pageFromUrl(urlText: string, sites: SiteTable): { page: PageRef; fragment: string } | null {
  let url: URL;
  try {
    url = new URL(urlText);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.port !== '' || url.username !== '' || url.password !== '') return null;
  const host = url.hostname;
  const local = sites.local.has(host);
  if (!local && !sites.remote.has(host)) return null;
  return { page: { host, local, pathAndQuery: url.pathname + url.search }, fragment: url.hash.slice(1) };
}

/** Long-form selector of the page (or in-page anchor) a URL points at, or `null`. */
export function selectorForUrl(urlText: string, sites: SiteTable): string | null {
  const found = pageFromUrl(urlText, sites);
  if (found === null) return null;
  // The URL parser already encoded the fragment; canonicalAnchor leaves it unchanged.
  const anchor = found.fragment === '' ? '' : canonicalAnchor(found.fragment);
  const target: PageTarget = anchor === '' ? { kind: 'root' } : { kind: 'anchor', anchor };
  return formatSelector({ kind: 'page', page: found.page, target });
}

/** Long-form selector of a search form's target, or `null` when the action is not served. */
export function selectorForSearch(action: string, param: string, sites: SiteTable): string | null {
  if (typeof param !== 'string' || param === '') return null;
  const found = pageFromUrl(action, sites);
  if (found === null) return null;
  return formatSelector({ kind: 'page', page: found.page, target: { kind: 'search', param } });
}

/** The page a search lands on: the form target with `param=<value>` appended to its query. */
export function searchPage(page: PageRef, param: string, value: string): PageRef {
  const pair = new URLSearchParams([[param, value]]).toString();
  const joined = `${page.pathAndQuery}${page.pathAndQuery.includes('?') ? '&' : '?'}${pair}`;
  const url = new URL(`https://${page.host}${joined}`);
  return { host: page.host, local: page.local, pathAndQuery: url.pathname + url.search };
}

/**
 * Node ids that `renderNode` may mint selectors for must match core's `NodeId` pattern;
 * exported for the minter's own check.
 */
export function isNodeId(id: string): boolean {
  return NODE_ID.test(id);
}
