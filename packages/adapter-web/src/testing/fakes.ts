/**
 * Test doubles. Nothing here touches the network, DNS or the real clock.
 *
 * - `fakeClock`: a manual clock and timer queue.
 * - `fakeNet`: a DNS table and an in-memory "internet" keyed by URL. It records every
 *   lookup and request, including the addresses the gateway told the transport to use.
 * - `fakeCore`: a stand-in for @gopherhole/core with the same contract, small enough
 *   to reason about: a regex "compiler" and a renderer that cuts by entry count.
 */
import type {
  CompiledPage,
  Entry,
  Menu,
  MenuItem,
  PageNode,
  RenderOptions,
  Rendered,
  TextDocument,
} from '@gopherhole/core';
import { MIN_BUDGET_TOKENS } from '@gopherhole/core';
import type { SetTimer } from '../async';
import type { CoreFunctions } from '../gateway';
import type { GatewayConfig } from '../types';
import type { LookupFn, ResolvedAddress, Transport, UpstreamRequest, UpstreamResponse } from '../upstream';

// ---------------------------------------------------------------------------
// Clock
// ---------------------------------------------------------------------------

export interface FakeClock {
  now: () => number;
  setTimer: SetTimer;
  /** Moves time forward, firing due timers in order. */
  advance(ms: number): void;
  readonly pending: number;
}

export function fakeClock(start = 1_000_000): FakeClock {
  let time = start;
  let seq = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => time,
    setTimer(ms, fn) {
      const id = seq++;
      timers.set(id, { at: time + ms, fn });
      return () => timers.delete(id);
    },
    advance(ms) {
      const until = time + ms;
      for (;;) {
        let next: [number, { at: number; fn: () => void }] | undefined;
        for (const entry of timers) if (entry[1].at <= until && (next === undefined || entry[1].at < next[1].at)) next = entry;
        if (next === undefined) break;
        timers.delete(next[0]);
        time = next[1].at;
        next[1].fn();
      }
      time = until;
    },
    get pending() {
      return timers.size;
    },
  };
}

/** Lets pending promise callbacks run. Uses no timer. */
export async function settle(rounds = 20): Promise<void> {
  for (let i = 0; i < rounds; i++) await new Promise<void>((r) => setImmediate(r));
}

// ---------------------------------------------------------------------------
// Network
// ---------------------------------------------------------------------------

export interface FakeRoute {
  readonly status?: number;
  readonly headers?: Record<string, string>;
  /** A string, or chunks. An iterable is pulled lazily, one chunk per read. */
  readonly body?: string | readonly (string | Uint8Array)[] | (() => Iterable<Uint8Array>);
  /** Never answers; rejects when the request's signal aborts, as undici does. */
  readonly hang?: boolean;
  /** Sends headers, then stalls the body until the signal aborts. */
  readonly hangBody?: boolean;
  /** Rejects as a refused connection. */
  readonly refuse?: boolean;
}

export interface FakeNet {
  readonly lookup: LookupFn;
  readonly transport: Transport;
  readonly requests: UpstreamRequest[];
  readonly lookups: string[];
  /** Responses whose `close()` was called. */
  readonly closed: number;
  /** Bodies opened but not yet closed. */
  readonly open: number;
  route(url: string, route: FakeRoute | ((req: UpstreamRequest) => FakeRoute)): void;
  /** Answers for a host. A list of answers is used one per lookup, the last one repeating. */
  dns(host: string, addresses: readonly string[] | Error | { readonly sequence: readonly (readonly string[])[] }): void;
}

const encoder = new TextEncoder();

function abortError(signal: AbortSignal): unknown {
  return signal.reason ?? new Error('aborted');
}

/** A DNS table where every host is public unless told otherwise; robots.txt is 404 unless routed. */
export function fakeNet(): FakeNet {
  const routes = new Map<string, FakeRoute | ((req: UpstreamRequest) => FakeRoute)>();
  const dnsTable = new Map<string, readonly string[] | Error | { readonly sequence: readonly (readonly string[])[] }>();
  const dnsCalls = new Map<string, number>();
  const requests: UpstreamRequest[] = [];
  const lookups: string[] = [];
  let closed = 0;
  let open = 0;

  const lookup: LookupFn = async (host) => {
    lookups.push(host);
    const n = dnsCalls.get(host) ?? 0;
    dnsCalls.set(host, n + 1);
    const entry = dnsTable.get(host) ?? ['93.184.216.34'];
    if (entry instanceof Error) throw entry;
    const answer: readonly string[] =
      'sequence' in entry ? (entry.sequence[Math.min(n, entry.sequence.length - 1)] ?? []) : entry;
    return answer.map((address): ResolvedAddress => ({ address, family: address.includes(':') ? 6 : 4 }));
  };

  const transport: Transport = (req) => {
    requests.push(req);
    const found = routes.get(req.url);
    const route: FakeRoute =
      typeof found === 'function'
        ? found(req)
        : (found ?? (req.url.endsWith('/robots.txt') ? { status: 404, body: 'not found' } : { status: 404, body: 'no route' }));
    if (route.refuse) return Promise.reject(Object.assign(new Error('connect ECONNREFUSED 10.0.0.1:443'), { code: 'ECONNREFUSED' }));
    if (route.hang) {
      return new Promise<UpstreamResponse>((_, reject) => {
        req.signal.addEventListener('abort', () => reject(abortError(req.signal)), { once: true });
      });
    }
    const source = route.body;
    const chunks: Iterable<string | Uint8Array> =
      source === undefined ? [] : typeof source === 'string' ? [source] : typeof source === 'function' ? source() : source;
    const hangBody = route.hangBody === true;
    async function* body(): AsyncGenerator<Uint8Array> {
      for (const c of chunks) yield typeof c === 'string' ? encoder.encode(c) : c;
      if (hangBody) {
        await new Promise<void>((_, reject) => {
          req.signal.addEventListener('abort', () => reject(abortError(req.signal)), { once: true });
        });
      }
    }
    open++;
    let isClosed = false;
    return Promise.resolve({
      status: route.status ?? 200,
      headers: Object.fromEntries(Object.entries(route.headers ?? { 'content-type': 'text/html; charset=utf-8' }).map(([k, v]) => [k.toLowerCase(), v])),
      body: body(),
      close() {
        if (isClosed) return;
        isClosed = true;
        closed++;
        open--;
      },
    });
  };

  return {
    lookup,
    transport,
    requests,
    lookups,
    get closed() {
      return closed;
    },
    get open() {
      return open;
    },
    route(url, route) {
      routes.set(url, route);
    },
    dns(host, addresses) {
      dnsTable.set(host, addresses);
    },
  };
}

export function html(title: string, body = ''): FakeRoute {
  return { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, body: `<title>${title}</title>${body}` };
}

// ---------------------------------------------------------------------------
// Core
// ---------------------------------------------------------------------------

const SELECTOR_FORBIDDEN = /[\t\r\n\0]/;

function checkSelector(selector: string): string {
  if (SELECTOR_FORBIDDEN.test(selector) || Buffer.byteLength(selector, 'utf8') > 255) {
    throw new Error(`minter produced an invalid selector: ${JSON.stringify(selector)}`);
  }
  return selector;
}

function absolute(href: string, base: string): string | null {
  try {
    const url = new URL(href, base);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * Understands just enough HTML for tests:
 *   <title>T</title>                       page title
 *   <a href="U">T</a>                      link entry in the root menu
 *   <h2 id="I">T</h2>                      a text node `s<n>` holding T; anchor I points at it
 *   <form action="A"><input name="N">      search entry
 *   <p>T</p>                               info entry
 */
export function fakeCompileHtml(source: string, options: { baseUrl: string }): CompiledPage {
  const title = /<title>([^<]*)<\/title>/.exec(source)?.[1] ?? 'Untitled';
  const entries: Entry[] = [{ kind: 'info', text: title }];
  const nodes: Record<string, PageNode> = {};
  const anchors: Record<string, string> = {};
  const tag = /<a href="([^"]*)">([^<]*)<\/a>|<h2 id="([^"]*)">([^<]*)<\/h2>|<form action="([^"]*)"><input name="([^"]*)">|<p>([^<]*)<\/p>/g;
  let n = 0;
  for (const m of source.matchAll(tag)) {
    if (m[1] !== undefined) {
      const url = absolute(m[1], options.baseUrl);
      if (url !== null) entries.push({ kind: 'link', url, title: m[2] ?? '' });
    } else if (m[3] !== undefined) {
      const id = `s${++n}`;
      nodes[id] = { kind: 'text', id, title: m[4] ?? '', lines: [m[4] ?? ''] };
      anchors[m[3]] = id;
      entries.push({ kind: 'node', id, title: m[4] ?? '' });
    } else if (m[5] !== undefined) {
      const action = absolute(m[5], options.baseUrl);
      if (action !== null) entries.push({ kind: 'search', title: 'Search', form: { action, param: m[6] ?? 'q' } });
    } else if (m[7] !== undefined) {
      entries.push({ kind: 'info', text: m[7] });
    }
  }
  nodes.root = { kind: 'menu', id: 'root', title, entries };
  const rawBytes = Buffer.byteLength(source, 'utf8');
  const rawTokens = Math.ceil(rawBytes / 4);
  return {
    baseUrl: options.baseUrl,
    title,
    rootId: 'root',
    nodes,
    anchors,
    stats: { rawBytes, rawTokens, codeTokens: 0, boilerplateTokens: 0, contentTokens: rawTokens },
  };
}

/** Entries (or lines) the fake renderer keeps per page at the minimum budget. */
export const FAKE_PAGE_AT_MIN = 4;

/**
 * Same contract as core's renderNode. A budget of `b` tokens keeps
 * `floor(b / (MIN_BUDGET_TOKENS / 4))` entries or lines: four at the minimum.
 */
export function fakeRenderNode(page: CompiledPage, id: string, options: RenderOptions): Rendered | null {
  if (options.maxTokens !== undefined && !(options.maxTokens >= MIN_BUDGET_TOKENS)) throw new RangeError('budget below minimum');
  if (!Object.hasOwn(page.nodes, id)) return null;
  const node = page.nodes[id] as PageNode;
  const offset = options.offset ?? 0;
  const keep =
    options.maxTokens === undefined ? Infinity : Math.floor(options.maxTokens / (MIN_BUDGET_TOKENS / FAKE_PAGE_AT_MIN));
  const { minter, host, port } = options;
  if (node.kind === 'text') {
    const rest = node.lines.slice(offset);
    if (rest.length <= keep) return { kind: 'text', doc: { lines: rest } };
    const next = offset + keep;
    return { kind: 'text', doc: { lines: [...rest.slice(0, keep), `[more: ${checkSelector(minter.node(id, next))}]`] }, next };
  }
  const items: MenuItem[] = [];
  const all = node.entries.slice(offset);
  const shown = all.slice(0, keep);
  for (const e of shown) {
    switch (e.kind) {
      case 'info':
        items.push({ type: 'i', display: e.text, selector: 'fake', host: '(NULL)', port: 0 });
        break;
      case 'node': {
        const target = page.nodes[e.id];
        items.push({ type: target?.kind === 'text' ? '0' : '1', display: e.title, selector: checkSelector(minter.node(e.id, 0)), host, port });
        break;
      }
      case 'link': {
        const s = minter.page(e.url);
        items.push(
          s === null
            ? { type: 'h', display: e.title, selector: `URL:${e.url}`, host, port }
            : { type: '1', display: e.title, selector: checkSelector(s), host, port },
        );
        break;
      }
      case 'search': {
        const s = minter.search(e.form);
        if (s !== null) items.push({ type: '7', display: e.title, selector: checkSelector(s), host, port });
        break;
      }
    }
  }
  if (all.length > shown.length) {
    const next = offset + shown.length;
    items.push({ type: '1', display: 'More', selector: checkSelector(minter.node(id, next)), host, port });
    return { kind: 'menu', menu: { items }, next };
  }
  return { kind: 'menu', menu: { items } };
}

export function fakeSerializeMenu(menu: Menu): string {
  return `${menu.items.map((i) => `${i.type}${i.display}\t${i.selector}\t${i.host}\t${i.port}\r\n`).join('')}.\r\n`;
}

export function fakeSerializeText(doc: TextDocument): string {
  return `${doc.lines.map((l) => `${l.startsWith('.') ? '.' : ''}${l}\r\n`).join('')}.\r\n`;
}

export const fakeCore: CoreFunctions = {
  compileHtml: fakeCompileHtml,
  renderNode: fakeRenderNode,
  serializeMenu: fakeSerializeMenu,
  serializeText: fakeSerializeText,
  estimateTokens: (text) => Math.ceil(Buffer.byteLength(text, 'utf8') / 4),
  errorMenu: (message, home) => ({ items: [{ type: '3', display: message, selector: '', host: home.host, port: home.port }] }),
};

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

export const TEST_CONFIG: GatewayConfig = {
  sites: [
    { host: 'en.wikipedia.org', startPath: '/wiki/Main_Page', label: 'Wikipedia' },
    { host: 'docs.python.org' },
    { host: 'www.rfc-editor.org' },
  ],
  gopherHost: 'gopher.test',
  gopherPort: 70,
  userAgent: 'Gopherhole/0.1 (+https://github.com/example/gopherhole)',
};

/** Every item that is not informational, for assertions. */
export function selectable(menu: Menu): MenuItem[] {
  return menu.items.filter((i) => i.type !== 'i');
}
