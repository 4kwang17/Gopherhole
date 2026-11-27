/**
 * The gateway: turns a selector into a menu or a text document, fetching the page
 * behind it through the guarded path when needed. See .kiro/steering/api.md for the
 * selector scheme and .kiro/steering/tech.md for the safety rules this implements.
 */
import {
  compileHtml,
  errorMenu,
  estimateTokens,
  LIMITS,
  MIN_BUDGET_TOKENS,
  renderNode,
  serializeMenu,
  serializeText,
} from '@gopherhole/core';
import type { CompiledPage, Menu, Rendered, SelectorMinter } from '@gopherhole/core';
import { createDeadline, createHostLimiter, raceSignal, realSetTimer, type SetTimer } from './async';
import { BUILTIN_ABOUT_ID, BUILTIN_ROOT_ID, builtinPage } from './builtins';
import { contentKind, decodeBody, parseContentType, textPage } from './content';
import { clampText, GatewayError, showHost, stripControls } from './errors';
import { createPageCache, type LoadResult } from './page-cache';
import { createRobotsCache, ROBOTS_MAX_BYTES } from './robots';
import {
  formatSelector,
  isWireSafe,
  MAX_TARGET_BYTES,
  pageFromUrl,
  pageUrl,
  parseSelector,
  searchPage,
  selectorForSearch,
  selectorForUrl,
  utf8Bytes,
  type PageRef,
  type PageTarget,
  type ParsedSelector,
  type SiteTable,
} from './selectors';
import { createShortIdTable, fitSelector } from './short-ids';
import { createUndiciTransport, systemLookup } from './transport';
import type {
  Gateway,
  GatewayConfig,
  GatewayResponse,
  LocalSite,
  MenuResponse,
  PageInspection,
  PageSource,
  PageSourceError,
  ResolveOptions,
  SiteConfig,
} from './types';
import { guardedGet, header, type FetchResult, type LookupFn, type Transport, type UpstreamEnv } from './upstream';

export type { LookupFn, ResolvedAddress, Transport, UpstreamRequest, UpstreamResponse } from './upstream';
export type { SetTimer } from './async';

/** The parts of @gopherhole/core the gateway calls. Tests swap in fakes. */
export interface CoreFunctions {
  readonly compileHtml: typeof compileHtml;
  readonly renderNode: typeof renderNode;
  readonly serializeMenu: typeof serializeMenu;
  readonly serializeText: typeof serializeText;
  readonly estimateTokens: typeof estimateTokens;
  readonly errorMenu: typeof errorMenu;
}

/** Internal sizes and timings. The defaults are the documented behaviour. */
export interface GatewayTuning {
  /** How long a failed load is remembered. Capped at `cacheTtlMs`. Default 30 s. */
  readonly failureTtlMs: number;
  /** Compiled pages kept. Default 128. */
  readonly cacheMaxEntries: number;
  /** Bound on the summed raw size of the pages kept. Default 64 MB. */
  readonly cacheMaxBytes: number;
  /** Short ids remembered. Default 10 000. */
  readonly shortIdMaxEntries: number;
  /** Upstream requests in flight per host. Default 2. */
  readonly perHostConcurrency: number;
  /** Requests waiting per host before new ones are refused. Default 32. */
  readonly perHostQueue: number;
  /** How long a robots.txt (or its 4xx) is trusted. Default 1 hour. */
  readonly robotsTtlMs: number;
  /** How long an unreachable robots.txt keeps a host closed. Default 2 minutes. */
  readonly robotsUnreachableTtlMs: number;
  /** Longest search string, in characters. Default 256. */
  readonly maxSearchChars: number;
}

/**
 * Seams for tests: everything that touches the network, DNS or the clock is injected
 * here so tests never leave the machine. Every field is optional; the defaults are the
 * real thing.
 */
export interface GatewayDeps {
  /** Milliseconds since the epoch. Drives cache and robots.txt expiry. Default `Date.now`. */
  readonly now?: () => number;
  /** Drives the upstream timeout. Default `setTimeout`, unref'd. */
  readonly setTimer?: SetTimer;
  /** Resolves a hostname to all its addresses. Default: the system resolver. */
  readonly lookup?: LookupFn;
  /** Sends one GET to one of the checked addresses. Default: undici, pinned to them. */
  readonly transport?: Transport;
  /** Default: the real functions from @gopherhole/core. */
  readonly core?: Partial<CoreFunctions>;
  readonly tuning?: Partial<GatewayTuning>;
}

const DEFAULTS = {
  cacheTtlMs: 10 * 60 * 1000,
  maxBodyBytes: 2 * 1024 * 1024,
  timeoutMs: 10_000,
  maxRedirects: 3,
} as const;

const DEFAULT_TUNING: GatewayTuning = {
  failureTtlMs: 30_000,
  cacheMaxEntries: 128,
  cacheMaxBytes: 64 * 1024 * 1024,
  shortIdMaxEntries: 10_000,
  perHostConcurrency: 2,
  perHostQueue: 32,
  robotsTtlMs: 60 * 60 * 1000,
  robotsUnreachableTtlMs: 2 * 60 * 1000,
  maxSearchChars: 256,
};

const ACCEPT_PAGE = 'text/html,application/xhtml+xml;q=0.9,text/plain;q=0.8';

const HOSTNAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const PSEUDO_HOST = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

interface LoadedPage {
  readonly page: CompiledPage;
  readonly sourceUrl: string;
  /** The decoded body exactly as the compiler received it, for `source`. */
  readonly raw: string;
  /**
   * Cache weight: twice the raw size, for the raw text plus the compiled page (which
   * holds a subset of the same text), so keeping the raw HTML stays under the bound.
   */
  readonly weight: number;
}

const loaded = (page: CompiledPage, sourceUrl: string, raw: string): LoadedPage => ({
  page,
  sourceUrl,
  raw,
  weight: 2 * utf8Bytes(raw),
});

/** Longest line of the text answered for an external link. */
const EXTERNAL_LINE_POINTS = 200;

type ResolvedConfig = Gateway['config'];

function resolveConfig(config: GatewayConfig): ResolvedConfig {
  const sites: SiteConfig[] = config.sites.map((site) => {
    const host = site.host;
    if (!HOSTNAME.test(host) || new URL(`https://${host}/`).hostname !== host) {
      throw new TypeError(`gateway config: "${host}" is not a lower-case hostname`);
    }
    const startPath = site.startPath ?? '/';
    if (!startPath.startsWith('/') || new URL(`https://${host}${startPath}`).hostname !== host) {
      throw new TypeError(`gateway config: start path of ${host} must start with "/"`);
    }
    return { host, startPath, label: site.label ?? host };
  });
  if (new Set(sites.map((s) => s.host)).size !== sites.length) {
    throw new TypeError('gateway config: a host is listed twice');
  }
  for (const key of Object.keys(config.localSites ?? {})) {
    if (!PSEUDO_HOST.test(key) || key === 'about') {
      throw new TypeError(`gateway config: "${key}" is not a usable pseudo-hostname for a local site`);
    }
  }
  const positive = (name: string, value: number, min: number) => {
    if (!Number.isFinite(value) || value < min) throw new RangeError(`gateway config: ${name} must be at least ${min}`);
    return value;
  };
  if (/[\u0000-\u001F\u007F]/.test(config.userAgent) || config.userAgent.trim() === '') {
    throw new TypeError('gateway config: userAgent must be one non-empty line');
  }
  if (/[\t\r\n\0]/.test(config.gopherHost) || config.gopherHost === '' || utf8Bytes(config.gopherHost) > LIMITS.hostBytes) {
    throw new TypeError('gateway config: gopherHost must be a hostname');
  }
  if (!Number.isInteger(config.gopherPort) || config.gopherPort < 0 || config.gopherPort > 65535) {
    throw new RangeError('gateway config: gopherPort must be an integer from 0 to 65535');
  }
  const resolved: ResolvedConfig = {
    sites,
    gopherHost: config.gopherHost,
    gopherPort: config.gopherPort,
    userAgent: config.userAgent,
    cacheTtlMs: positive('cacheTtlMs', config.cacheTtlMs ?? DEFAULTS.cacheTtlMs, 0),
    maxBodyBytes: positive('maxBodyBytes', config.maxBodyBytes ?? DEFAULTS.maxBodyBytes, 1),
    timeoutMs: positive('timeoutMs', config.timeoutMs ?? DEFAULTS.timeoutMs, 1),
    maxRedirects: Math.floor(positive('maxRedirects', config.maxRedirects ?? DEFAULTS.maxRedirects, 0)),
  };
  return config.localSites === undefined ? resolved : { ...resolved, localSites: config.localSites };
}

/** A selector echoed back to a client: forbidden characters removed, at most 255 bytes. */
function truncateSelector(selector: string): string {
  const cleaned = selector.replace(/[\t\r\n\0]/g, '');
  if (utf8Bytes(cleaned) <= LIMITS.selectorBytes) return cleaned;
  let out = '';
  for (const ch of cleaned) {
    if (utf8Bytes(out + ch) > LIMITS.selectorBytes) break;
    out += ch;
  }
  return out;
}

function statusMessage(status: number): string {
  if (status === 404 || status === 410) return `The site has no page at this address (HTTP ${status}).`;
  if (status === 401 || status === 403) return `The site refused the request (HTTP ${status}).`;
  if (status === 429) return 'The site asks the gateway to slow down (HTTP 429).';
  if (status >= 500 && status <= 599) return `The site had an error (HTTP ${status}).`;
  return `The site answered with HTTP status ${status}.`;
}

export function createGateway(config: GatewayConfig, deps: GatewayDeps = {}): Gateway {
  const cfg = resolveConfig(config);
  const tuning: GatewayTuning = { ...DEFAULT_TUNING, ...deps.tuning };
  const core: CoreFunctions = {
    compileHtml,
    renderNode,
    serializeMenu,
    serializeText,
    estimateTokens,
    errorMenu,
    ...deps.core,
  };
  const now = deps.now ?? Date.now;
  const setTimer = deps.setTimer ?? realSetTimer;
  const home = { host: cfg.gopherHost, port: cfg.gopherPort };
  const localSites: Readonly<Record<string, LocalSite>> = cfg.localSites ?? {};

  const sites: SiteTable = {
    remote: new Set(cfg.sites.map((s) => s.host)),
    local: new Set(Object.keys(localSites)),
  };

  const env: UpstreamEnv = {
    isAllowedHost: (host) => sites.remote.has(host),
    lookup: deps.lookup ?? systemLookup,
    transport: deps.transport ?? createUndiciTransport({ timeoutMs: cfg.timeoutMs }),
    limiter: createHostLimiter(tuning.perHostConcurrency, tuning.perHostQueue),
    userAgent: cfg.userAgent,
    maxRedirects: cfg.maxRedirects,
  };

  const robots = createRobotsCache({
    fetch: (url, signal) =>
      guardedGet(url, { signal, maxBytes: ROBOTS_MAX_BYTES, overflow: 'truncate', accept: 'text/plain' }, env),
    now,
    setTimer,
    timeoutMs: cfg.timeoutMs,
    ttlMs: tuning.robotsTtlMs,
    unreachableTtlMs: tuning.robotsUnreachableTtlMs,
    maxHosts: 256,
  });

  const cache = createPageCache<LoadedPage>({
    now,
    ttlMs: cfg.cacheTtlMs,
    failureTtlMs: Math.min(tuning.failureTtlMs, cfg.cacheTtlMs),
    maxEntries: tuning.cacheMaxEntries,
    maxWeight: tuning.cacheMaxBytes,
    weigh: (entry) => entry.weight,
  });

  const shortIds = createShortIdTable(tuning.shortIdMaxEntries);
  const fit = (longForm: string) => fitSelector(longForm, shortIds);

  const builtin = builtinPage({
    remote: cfg.sites.map((s) => ({ host: s.host, url: `https://${s.host}${s.startPath ?? '/'}`, label: s.label ?? s.host })),
    local: Object.entries(localSites).map(([key, site]) => ({ url: `https://${key}/`, label: site.title })),
    maxBodyBytes: cfg.maxBodyBytes,
    timeoutMs: cfg.timeoutMs,
    maxRedirects: cfg.maxRedirects,
    cacheTtlMs: cfg.cacheTtlMs,
  });

  // ---------------------------------------------------------------------------
  // Minting
  // ---------------------------------------------------------------------------

  const mintUrl = (url: string): string | null => {
    const long = selectorForUrl(url, sites);
    return long === null || utf8Bytes(long) > MAX_TARGET_BYTES ? null : fit(long);
  };

  const mintSearch = (action: string, param: string): string | null => {
    const long = selectorForSearch(action, param, sites);
    return long === null || utf8Bytes(long) > MAX_TARGET_BYTES ? null : fit(long);
  };

  const pageSelector = (page: PageRef, target: PageTarget): string =>
    fit(formatSelector({ kind: 'page', page, target }));

  const pageMinter = (page: PageRef, rootId: string): SelectorMinter => ({
    node: (id, offset) =>
      pageSelector(page, id === rootId && offset === 0 ? { kind: 'root' } : { kind: 'node', id, offset }),
    page: mintUrl,
    search: (form) => mintSearch(form.action, form.param),
  });

  const builtinMinter: SelectorMinter = {
    node: (id, offset) =>
      formatSelector(id === BUILTIN_ABOUT_ID ? { kind: 'about', offset } : { kind: 'root', offset }),
    page: mintUrl,
    search: () => null,
  };

  // ---------------------------------------------------------------------------
  // Loading
  // ---------------------------------------------------------------------------

  const timeoutError = (host: string) => () =>
    new GatewayError('timeout', `${showHost(host)} did not answer within ${Math.round(cfg.timeoutMs / 1000)} seconds.`);

  const compile = (html: string, baseUrl: string): CompiledPage => {
    let page: CompiledPage;
    try {
      page = core.compileHtml(html, { baseUrl });
    } catch {
      throw new GatewayError('render', 'The gateway could not read this page.');
    }
    if (page === null || typeof page !== 'object' || !Object.hasOwn(page.nodes ?? {}, page.rootId)) {
      throw new GatewayError('render', 'The gateway could not read this page.');
    }
    return page;
  };

  const fromResponse = (result: FetchResult): LoadedPage => {
    if (result.status < 200 || result.status > 299) throw new GatewayError('status', statusMessage(result.status));
    const type = parseContentType(header(result.headers, 'content-type'));
    const kind = contentKind(type, result.body);
    if (kind === 'other') {
      throw new GatewayError('content-type', `The gateway reads HTML and plain text; this is ${type.essence ?? (type.present ? 'an unknown format' : 'binary data')}.`);
    }
    const text = decodeBody(result.body, type.charset, kind === 'html');
    if (kind === 'html') return loaded(compile(text, result.url.href), result.url.href, text);
    let page: CompiledPage;
    try {
      page = textPage(text, result.url, core.estimateTokens);
    } catch {
      throw new GatewayError('render', 'The gateway could not read this page.');
    }
    return loaded(page, result.url.href, text);
  };

  const loadRemote = async (page: PageRef): Promise<LoadedPage> => {
    const deadline = createDeadline(cfg.timeoutMs, setTimer, timeoutError(page.host));
    try {
      const result = await guardedGet(
        new URL(pageUrl(page)),
        {
          signal: deadline.signal,
          maxBytes: cfg.maxBodyBytes,
          overflow: 'error',
          accept: ACCEPT_PAGE,
          beforeHop: (url, signal) => robots.check(url, signal),
        },
        env,
      );
      return fromResponse(result);
    } finally {
      deadline.cancel();
    }
  };

  const loadLocal = async (page: PageRef): Promise<LoadedPage> => {
    const site = localSites[page.host];
    if (site === undefined || !Object.hasOwn(localSites, page.host)) {
      throw new GatewayError('not-served', `The gateway does not serve ${showHost(page.host)}.`);
    }
    const deadline = createDeadline(cfg.timeoutMs, setTimer, timeoutError(page.host));
    let answer: { status: number; html: string };
    try {
      answer = await raceSignal(Promise.resolve().then(() => site.fetch(page.pathAndQuery)), deadline.signal);
    } catch (error) {
      if (error instanceof GatewayError) throw error;
      throw new GatewayError('internal', `${clampText(site.title)} failed to answer.`);
    } finally {
      deadline.cancel();
    }
    if (answer === null || typeof answer !== 'object' || typeof answer.status !== 'number' || typeof answer.html !== 'string') {
      throw new GatewayError('internal', `${clampText(site.title)} failed to answer.`);
    }
    if (answer.status === 404) throw new GatewayError('status', 'That page is not on this site (404).');
    if (answer.status < 200 || answer.status > 299) throw new GatewayError('status', statusMessage(answer.status));
    const url = pageUrl(page);
    return loaded(compile(answer.html, url), url, answer.html);
  };

  const loadPage = (page: PageRef): Promise<LoadResult<LoadedPage>> =>
    cache.get(pageUrl(page), () => (page.local ? loadLocal(page) : loadRemote(page)));

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------

  const failureMenu = (message: string): Menu => {
    const display = clampText(message);
    try {
      const menu = core.errorMenu(display, home);
      if (menu && Array.isArray(menu.items) && menu.items.some((item) => item.type === '3')) return menu;
    } catch {
      // fall through to the plain form
    }
    return { items: [{ type: '3', display, selector: '', host: home.host, port: home.port }] };
  };

  const failure = (selector: string, error: unknown): MenuResponse => ({
    kind: 'menu',
    selector,
    menu: failureMenu(error instanceof GatewayError ? error.message : 'The gateway could not answer this request.'),
  });

  const checkBudget = (maxTokens: number | undefined): number | undefined => {
    if (maxTokens === undefined) return undefined;
    if (typeof maxTokens !== 'number' || !Number.isFinite(maxTokens) || maxTokens < MIN_BUDGET_TOKENS) {
      throw new GatewayError('budget', `max_tokens must be at least ${MIN_BUDGET_TOKENS}.`);
    }
    return Math.floor(maxTokens);
  };

  /** Where a rendered node belongs: absent for the gateway's own pages. */
  interface PageContext {
    readonly sourceUrl: string;
    /** Selector of the page's root menu. */
    readonly pageSelector: string;
  }

  const render = (
    compiled: CompiledPage,
    nodeId: string,
    offset: number,
    minter: SelectorMinter,
    maxTokens: number | undefined,
    context: PageContext | undefined,
  ): GatewayResponse => {
    let rendered: Rendered | null;
    try {
      rendered = core.renderNode(compiled, nodeId, {
        minter,
        host: home.host,
        port: home.port,
        offset,
        ...(maxTokens === undefined ? {} : { maxTokens }),
      });
    } catch (error) {
      if (error instanceof RangeError && maxTokens !== undefined) {
        throw new GatewayError('budget', `max_tokens must be at least ${MIN_BUDGET_TOKENS}.`);
      }
      throw new GatewayError('render', 'The gateway could not render this page.');
    }
    if (rendered === null) throw new GatewayError('no-node', 'That section is not on the page any more. Go back.');
    const node = Object.hasOwn(compiled.nodes, nodeId) ? compiled.nodes[nodeId] : undefined;
    const rawTitle = nodeId === compiled.rootId ? compiled.title : node?.title;
    const title = context !== undefined && typeof rawTitle === 'string' ? stripControls(rawTitle) : undefined;
    const base = {
      selector: minter.node(nodeId, offset),
      ...(context === undefined ? {} : { sourceUrl: context.sourceUrl, pageSelector: context.pageSelector }),
      ...(title === undefined ? {} : { title }),
      ...(rendered.next === undefined ? {} : { next: minter.node(nodeId, rendered.next) }),
    };
    return rendered.kind === 'menu' ? { kind: 'menu', ...base, menu: rendered.menu } : { kind: 'text', ...base, doc: rendered.doc };
  };

  const findAnchor = (compiled: CompiledPage, anchor: string): string | null => {
    const candidates = [anchor];
    try {
      candidates.push(decodeURIComponent(anchor));
    } catch {
      // keep the raw form only
    }
    for (const name of candidates) {
      if (Object.hasOwn(compiled.anchors, name)) {
        const id = compiled.anchors[name];
        if (id !== undefined && Object.hasOwn(compiled.nodes, id)) return id;
      }
    }
    return null;
  };

  const cleanSearch = (search: unknown): string => {
    const text = stripControls(typeof search === 'string' ? search : String(search)).trim();
    if (Array.from(text).length > tuning.maxSearchChars) {
      throw new GatewayError('search-too-long', `The search text is too long (at most ${tuning.maxSearchChars} characters).`);
    }
    return text;
  };

  const resolvePage = async (
    page: PageRef,
    target: PageTarget,
    options: ResolveOptions,
    maxTokens: number | undefined,
  ): Promise<GatewayResponse> => {
    if (target.kind === 'search') {
      if (options.search === undefined) {
        const selector = pageSelector(page, target);
        return {
          kind: 'menu',
          selector,
          menu: {
            items: [{ type: '7', display: clampText(`Search ${page.host}`), selector, host: home.host, port: home.port }],
          },
        };
      }
      const results = searchPage(page, target.param, cleanSearch(options.search));
      return resolvePage(results, { kind: 'root' }, {}, maxTokens);
    }

    const loaded = await loadPage(page);
    if (!loaded.ok) throw loaded.error;
    const { page: compiled, sourceUrl } = loaded.value;

    let nodeId = compiled.rootId;
    let offset = 0;
    if (target.kind === 'node') {
      if (Object.hasOwn(compiled.nodes, target.id)) {
        nodeId = target.id;
        offset = target.offset;
      } else {
        const viaAnchor = target.offset === 0 ? findAnchor(compiled, target.id) : null;
        if (viaAnchor === null) throw new GatewayError('no-node', 'That section is not on the page any more. Go back.');
        nodeId = viaAnchor;
      }
    } else if (target.kind === 'anchor') {
      nodeId = findAnchor(compiled, target.anchor) ?? compiled.rootId;
    }
    const minter = pageMinter(page, compiled.rootId);
    const context: PageContext = { sourceUrl, pageSelector: minter.node(compiled.rootId, 0) };
    return render(compiled, nodeId, offset, minter, maxTokens, context);
  };

  /**
   * An `h` item carries the gateway's own host, so a client that does not understand
   * `URL:` asks the gateway for it. Answer with a short note naming the URL; never fetch.
   */
  const externalNote = (parsed: Extract<ParsedSelector, { kind: 'external' }>): GatewayResponse => {
    let url: URL;
    try {
      url = new URL(parsed.url);
    } catch {
      throw new GatewayError('external', 'That link is not a web address the gateway can show.');
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      throw new GatewayError('external', 'That link is not a web address the gateway can show.');
    }
    const points = Array.from(stripControls(url.href));
    const shown =
      points.length <= EXTERNAL_LINE_POINTS ? points.join('') : `${points.slice(0, EXTERNAL_LINE_POINTS - 1).join('')}\u2026`;
    return {
      kind: 'text',
      selector: truncateSelector(formatSelector(parsed)),
      doc: { lines: ['This link leaves the gateway, which does not fetch it.', 'Open it in a web browser:', '', shown] },
    };
  };

  const notServed = (parsed: Extract<ParsedSelector, { kind: 'invalid' }>): GatewayError => {
    switch (parsed.reason) {
      case 'not-served':
        return new GatewayError('not-served', `The gateway does not serve ${showHost(parsed.host ?? '')}.`);
      case 'too-long':
        return new GatewayError('bad-selector', 'That selector is too long.');
      case 'malformed':
        return new GatewayError('bad-selector', 'The gateway does not know that selector.');
    }
  };

  const resolveParsed = async (
    parsed: ParsedSelector,
    options: ResolveOptions,
    maxTokens: number | undefined,
  ): Promise<GatewayResponse> => {
    switch (parsed.kind) {
      case 'invalid':
        throw notServed(parsed);
      case 'external':
        return externalNote(parsed);
      case 'short': {
        const target = shortIds.lookup(parsed.id);
        if (target === undefined) throw new GatewayError('expired', 'This link has expired. Go back and open it again.');
        const inner = parseSelector(target, sites);
        if (inner.kind === 'short') throw new GatewayError('internal', 'The gateway could not answer this request.');
        return resolveParsed(inner, options, maxTokens);
      }
      case 'root':
        return render(builtin, BUILTIN_ROOT_ID, parsed.offset, builtinMinter, maxTokens, undefined);
      case 'about':
        return render(builtin, BUILTIN_ABOUT_ID, parsed.offset, builtinMinter, maxTokens, undefined);
      case 'page':
        return resolvePage(parsed.page, parsed.target, options, maxTokens);
    }
  };

  /**
   * What to call the request in a failure: its canonical form when it parsed and fits.
   * Never registers a short id, so failed requests cannot push real ids out of the table.
   */
  const echo = (raw: unknown, parsed: ParsedSelector): string => {
    if (parsed.kind === 'short') return `~${parsed.id}`;
    if (parsed.kind !== 'invalid') {
      try {
        const canonical = formatSelector(parsed);
        if (isWireSafe(canonical)) return canonical;
      } catch {
        // fall through
      }
    }
    return truncateSelector(typeof raw === 'string' ? raw : '');
  };

  /** Expands a short id; `null` when it is unknown. */
  const expand = (parsed: ParsedSelector): ParsedSelector | null => {
    if (parsed.kind !== 'short') return parsed;
    const target = shortIds.lookup(parsed.id);
    return target === undefined ? null : parseSelector(target, sites);
  };

  /** The page behind a URL or a selector, for `source`. Throws a GatewayError when there is none. */
  const pageBehind = (input: unknown): PageRef => {
    if (typeof input !== 'string') throw new GatewayError('bad-selector', 'The gateway does not know that selector.');
    const text = input.trim();
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) && !/^https?:\/\//i.test(text)) {
      throw new GatewayError('not-served', 'The gateway reads only http and https addresses.');
    }
    if (/^https?:\/\//i.test(text)) {
      const found = pageFromUrl(text, sites);
      if (found !== null) return found.page;
      let host = '';
      try {
        host = new URL(text).hostname;
      } catch {
        // not a URL at all
      }
      throw new GatewayError('not-served', host === '' ? 'The gateway does not serve that address.' : `The gateway does not serve ${showHost(host)}.`);
    }
    const parsed = expand(parseSelector(text, sites));
    if (parsed === null) throw new GatewayError('expired', 'This link has expired. Go back and open it again.');
    if (parsed.kind === 'invalid') throw notServed(parsed);
    if (parsed.kind !== 'page') throw new GatewayError('bad-selector', 'That selector is not a web page.');
    return parsed.page;
  };

  return {
    config: cfg,

    async resolve(selector, options = {}) {
      let parsed: ParsedSelector = { kind: 'invalid', reason: 'malformed' };
      try {
        parsed = parseSelector(typeof selector === 'string' ? selector : '', sites);
        const maxTokens = checkBudget(options?.maxTokens);
        return await resolveParsed(parsed, options ?? {}, maxTokens);
      } catch (error) {
        try {
          return failure(echo(selector, parsed), error);
        } catch {
          return {
            kind: 'menu',
            selector: '',
            menu: {
              items: [{ type: '3', display: 'The gateway could not answer this request.', selector: '', host: home.host, port: home.port }],
            },
          };
        }
      }
    },

    async inspect(selector): Promise<PageInspection | null> {
      try {
        const parsed = expand(parseSelector(typeof selector === 'string' ? selector : '', sites));
        if (parsed === null || parsed.kind !== 'page') return null;
        const loaded = await loadPage(parsed.page);
        if (!loaded.ok) return null;
        const { page: compiled, sourceUrl } = loaded.value;
        const minter = pageMinter(parsed.page, compiled.rootId);
        const rendered = core.renderNode(compiled, compiled.rootId, { minter, host: home.host, port: home.port });
        if (rendered === null) return null;
        const wire = rendered.kind === 'menu' ? core.serializeMenu(rendered.menu) : core.serializeText(rendered.doc);
        return {
          selector: minter.node(compiled.rootId, 0),
          url: sourceUrl,
          title: compiled.title,
          stats: compiled.stats,
          menuBytes: utf8Bytes(wire),
          menuTokens: core.estimateTokens(wire),
        };
      } catch {
        return null;
      }
    },

    async source(urlOrSelector): Promise<PageSource | PageSourceError> {
      const refuse = (error: unknown): PageSourceError => ({
        ok: false,
        error: clampText(error instanceof GatewayError ? error.message : 'The gateway could not answer this request.'),
      });
      try {
        const page = pageBehind(urlOrSelector);
        const result = await loadPage(page);
        if (!result.ok) return refuse(result.error);
        return { ok: true, selector: pageSelector(page, { kind: 'root' }), url: result.value.sourceUrl, html: result.value.raw };
      } catch (error) {
        return refuse(error);
      }
    },

    toSelector(urlOrSelector) {
      try {
        if (typeof urlOrSelector !== 'string') return null;
        const input = urlOrSelector.trim();
        if (/^https?:\/\//i.test(input)) return mintUrl(input);
        const parsed = parseSelector(input, sites);
        switch (parsed.kind) {
          case 'invalid':
          case 'external':
            return null;
          case 'short':
            return shortIds.lookup(parsed.id) === undefined ? null : `~${parsed.id}`;
          default:
            return fit(formatSelector(parsed));
        }
      } catch {
        return null;
      }
    },
  };
}
