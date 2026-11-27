import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { estimateTokens, MIN_BUDGET_TOKENS, parseMenu, serializeMenu } from '@gopherhole/core';
import type { InfoView, InspectView, ResolveView } from './api-types';
import { errorLog, PUBLIC_PORT, startTestServer, type TestServer } from './testing/harness';

const THEME_SCRIPT = "\n      document.documentElement.dataset.theme = 'green';\n    ";
const INDEX_HTML = `<!doctype html><html><head><script>${THEME_SCRIPT}</script><script type="module" src="/assets/index-abc123.js"></script></head><body><div id="root"></div></body></html>`;

let dir: string;
let webRoot: string;
let benchRoot: string;

async function makeFolders() {
  dir = await mkdtemp(join(tmpdir(), 'gopherhole-http-'));
  webRoot = join(dir, 'web');
  benchRoot = join(dir, 'bench', 'results');
  await mkdir(join(webRoot, 'assets'), { recursive: true });
  await mkdir(join(benchRoot, 'sample'), { recursive: true });
  await writeFile(join(webRoot, 'index.html'), INDEX_HTML);
  await writeFile(join(webRoot, 'assets', 'index-abc123.js'), 'console.log(1);\n');
  await writeFile(join(webRoot, 'assets', 'font-x1.woff2'), Buffer.from([0x77, 0x4f, 0x46, 0x32]));
  await writeFile(join(webRoot, '.env'), 'SECRET=1\n');
  await writeFile(join(dir, 'outside.txt'), 'outside the folder\n');
  await writeFile(join(benchRoot, 'sample', 'run 1#a.json'), '{"ok":true}\n');
  await writeFile(join(benchRoot, 'summary.md'), '# Summary\n');
  await writeFile(join(benchRoot, 'evil.html'), '<script>alert(1)</script>');
  await symlink(join(dir, 'outside.txt'), join(benchRoot, 'link.txt'));
  await symlink(join(dir, 'outside.txt'), join(webRoot, 'assets', 'link.js'));
}

/** A raw request, for targets `fetch` would normalize away. */
function rawRequest(port: number, target: string): Promise<{ status: number; head: string; body: string }> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: '127.0.0.1', port });
    const chunks: Buffer[] = [];
    socket.on('connect', () => socket.write(`GET ${target} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`));
    socket.on('data', (c: Buffer) => chunks.push(c));
    socket.on('error', reject);
    socket.on('close', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const split = text.indexOf('\r\n\r\n');
      resolve({ status: Number(text.slice(9, 12)), head: text.slice(0, split), body: text.slice(split + 4) });
    });
  });
}

describe('http server', () => {
  let server: TestServer;
  const log = errorLog();
  const get = (path: string, init?: RequestInit) => fetch(`${server.base}${path}`, init);
  const json = async <T>(path: string, status = 200): Promise<T> => {
    const res = await get(path);
    expect(res.status).toBe(status);
    expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
    return (await res.json()) as T;
  };

  beforeAll(async () => {
    await makeFolders();
    server = await startTestServer({}, { webRoot, benchRoot, logError: log.logError });
  });
  afterAll(async () => {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  });
  afterEach(() => expect(log.entries).toEqual([]));

  it('GET /healthz', async () => {
    const res = await get('/healthz');
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('ok\n');
  });

  it('GET /api/info', async () => {
    const info = await json<InfoView>('/api/info');
    expect(info.name).toBe('gopherhole');
    expect(info.gopherHost).toBe('localhost');
    expect(info.gopherPort).toBe(PUBLIC_PORT);
    expect(info.minBudgetTokens).toBe(MIN_BUDGET_TOKENS);
    expect(info.sites).toEqual([expect.objectContaining({ host: 'demo', local: true })]);
    const demo = info.sites[0];
    const resolved = await json<ResolveView>(`/api/resolve?selector=${encodeURIComponent(demo?.selector ?? '')}`);
    expect(resolved.kind).toBe('menu');
    expect(resolved.sourceUrl).toBe('/demo/');
  });

  it('GET /api/resolve: the root menu, a page, a URL, a search, a continuation', async () => {
    const root = await json<ResolveView>('/api/resolve?selector=');
    expect(root.kind).toBe('menu');
    expect(root.sourceUrl).toBeUndefined();
    expect(root.bytes).toBe(Buffer.byteLength(root.wire));
    expect(root.tokens).toBe(estimateTokens(root.wire));
    if (root.kind === 'menu') expect(serializeMenu({ items: root.items })).toBe(root.wire);

    const page = await json<ResolveView>('/api/resolve?selector=demo/');
    expect(page.kind).toBe('menu');
    expect(page.sourceUrl).toBe('/demo/');
    const byUrl = await json<ResolveView>(`/api/resolve?selector=${encodeURIComponent('https://demo/')}`);
    expect(byUrl.wire).toBe(page.wire);

    const search = page.kind === 'menu' ? page.items.find((item) => item.type === '7') : undefined;
    expect(search).toBeDefined();
    if (search) {
      const results = await json<ResolveView>(`/api/resolve?selector=${encodeURIComponent(search.selector)}&search=ferry`);
      expect(results.kind).toBe('menu');
      expect(results.sourceUrl).toMatch(/^\/demo\/search\?/);
      if (results.kind === 'menu') expect(results.items.some((item) => item.type === '3')).toBe(false);
    }

    // Some node of the demo site is larger than the smallest budget.
    const items = page.kind === 'menu' ? page.items.filter((item) => item.type === '0' || item.type === '1') : [];
    let next: string | undefined;
    for (const item of items) {
      const cut = await json<ResolveView>(`/api/resolve?selector=${encodeURIComponent(item.selector)}&max_tokens=${MIN_BUDGET_TOKENS}`);
      expect(cut.tokens).toBeLessThanOrEqual(MIN_BUDGET_TOKENS);
      if (cut.next !== undefined) {
        next = cut.next;
        break;
      }
    }
    expect(next).toBeDefined();
    const rest = await json<ResolveView>(`/api/resolve?selector=${encodeURIComponent(next ?? '')}`);
    expect(rest.wire.length).toBeGreaterThan(3);
  });

  it('GET /api/resolve: failures are a type 3 menu with status 200', async () => {
    for (const selector of ['https://example.com/x', 'example.com/x', 'demo/no/such/page', '~zzzz']) {
      const view = await json<ResolveView>(`/api/resolve?selector=${encodeURIComponent(selector)}`);
      expect(view.kind).toBe('menu');
      if (view.kind === 'menu') expect(view.items.map((item) => item.type)).toContain('3');
    }
  });

  it('GET /api/resolve: bad input is status 400 with an ApiError', async () => {
    for (const query of [
      `selector=${'a'.repeat(2049)}`,
      'selector=demo/&max_tokens=10',
      `selector=demo/&max_tokens=${MIN_BUDGET_TOKENS - 1}`,
      'selector=demo/&max_tokens=abc',
      'selector=demo/&max_tokens=1e3',
      'selector=demo/&max_tokens=-500',
      'selector=a&selector=b',
      `selector=demo/&search=${'q'.repeat(1025)}`,
    ]) {
      const body = await json<{ error: string }>(`/api/resolve?${query}`, 400);
      expect(typeof body.error).toBe('string');
      expect(body.error.length).toBeGreaterThan(5);
    }
  });

  it('GET /api/inspect', async () => {
    const view = await json<InspectView>('/api/inspect?selector=demo/');
    expect(view.url).toBe('/demo/');
    expect(view.parts.code + view.parts.boilerplate + view.parts.content).toBe(view.raw.tokens);
    expect(view.menu.tokens).toBeLessThan(view.raw.tokens);
    expect((await json<InspectView>(`/api/inspect?selector=${encodeURIComponent('https://demo/')}`)).url).toBe('/demo/');
    for (const selector of ['', 'about', 'example.com/', 'https://example.com/']) {
      expect((await json<{ error: string }>(`/api/inspect?selector=${encodeURIComponent(selector)}`, 404)).error).toBeTruthy();
    }
    await json(`/api/inspect?selector=${'a'.repeat(3000)}`, 400);
  });

  it('GET /api/replay: 404 without a replay file, the file once it exists, 500 when it is broken', async () => {
    expect((await json<{ error: string }>('/api/replay', 404)).error).toMatch(/no benchmark runs/i);
    await writeFile(join(benchRoot, 'replay.json'), JSON.stringify({ model: 'm', tasks: [] }));
    expect(await json('/api/replay')).toEqual({ model: 'm', tasks: [] });
    await writeFile(join(benchRoot, 'replay.json'), '{ not json');
    await json('/api/replay', 500);
    await rm(join(benchRoot, 'replay.json'));
  });

  it('unknown API routes and wrong methods', async () => {
    await json('/api/nope', 404);
    const post = await get('/api/info', { method: 'POST' });
    expect(post.status).toBe(405);
    expect(post.headers.get('allow')).toBe('GET, HEAD');
    expect((await get('/', { method: 'DELETE' })).status).toBe(405);
    const getMcp = await get('/mcp');
    expect(getMcp.status).toBe(405);
    expect(getMcp.headers.get('allow')).toBe('POST');
  });

  it('GET /demo/*: the original HTML under its own policy', async () => {
    const redirect = await get('/demo?x=1', { redirect: 'manual' });
    expect(redirect.status).toBe(301);
    expect(redirect.headers.get('location')).toBe('/demo/?x=1');

    const res = await get('/demo/');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'unsafe-inline'");
    expect(csp).toContain('sandbox allow-scripts allow-forms');
    expect(csp).not.toMatch(/connect-src|https?:/);
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(await res.text()).toMatch(/<html/i);

    expect((await get('/demo/search?q=ferry')).status).toBe(200);
    expect((await get('/demo/no/such/page')).status).toBe(404);
  });

  it('GET /bench/results/*: read-only and confined', async () => {
    const res = await get('/bench/results/sample/run%201%23a.json');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await res.json()).toEqual({ ok: true });
    expect((await get('/bench/results/summary.md')).headers.get('content-type')).toBe('text/plain; charset=utf-8');
    // An HTML file there cannot run: it is sandboxed with nothing allowed.
    const evil = await get('/bench/results/evil.html');
    expect(evil.headers.get('content-security-policy')).toMatch(/default-src 'none'.*sandbox/);

    for (const target of [
      '/bench/results/',
      '/bench/results/sample',
      '/bench/results/../package.json',
      '/bench/results/%2e%2e/%2e%2e/package.json',
      '/bench/results/..%2f..%2fpackage.json',
      '/bench/results/sample%2f..%2f..%2foutside.txt',
      '/bench/results/..%5c..%5coutside.txt',
      '/bench/results/%00',
      '/bench/results/%zz',
      '/bench/results/link.txt',
      '/bench/results/.hidden',
      '/bench/other',
      '/bench/results/sample/run%201%23a.json/..',
    ]) {
      const raw = await rawRequest(server.http.port, target);
      expect([400, 404], target).toContain(raw.status);
      expect(raw.body, target).not.toMatch(/outside the folder|"name"|SECRET/);
    }
  });

  it('serves the web client with a policy that admits its inline script', async () => {
    const res = await get('/');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-cache');
    const csp = res.headers.get('content-security-policy') ?? '';
    const hash = createHash('sha256').update(THEME_SCRIPT, 'utf8').digest('base64');
    expect(csp).toContain(`script-src 'self' 'sha256-${hash}'`);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain('unsafe-inline');
    expect(await res.text()).toBe(INDEX_HTML);
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');

    const js = await get('/assets/index-abc123.js');
    expect(js.status).toBe(200);
    expect(js.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(js.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect((await get('/assets/font-x1.woff2')).headers.get('content-type')).toBe('font/woff2');

    // Client routes fall back to index.html; missing files with an extension do not.
    expect(await (await get('/browse/demo')).text()).toBe(INDEX_HTML);
    expect(await (await get('/index.html')).text()).toBe(INDEX_HTML);
    expect((await get('/assets/missing-123.js')).status).toBe(404);
    expect((await get('/favicon.ico')).status).toBe(404);

    const head = await get('/', { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
  });

  it('keeps the static handler inside its folder', async () => {
    for (const target of [
      '/../outside.txt',
      '/%2e%2e/outside.txt',
      '/assets/..%2f..%2foutside.txt',
      '/assets/%2e%2e%2f%2e%2e%2foutside.txt',
      '/..%5coutside.txt',
      '/.env',
      '/%2eenv',
      '/assets/link.js',
      '/assets/%00.js',
      '/%zz.js',
      '//etc/passwd',
      'http://evil.example/',
      '*',
    ]) {
      const raw = await rawRequest(server.http.port, target);
      expect(raw.body, target).not.toMatch(/outside the folder|SECRET|root:/);
      // Either refused, or (for paths without an extension) the client's index page.
      if (raw.status === 200) expect(raw.body, target).toBe(INDEX_HTML);
      else expect([400, 404], target).toContain(raw.status);
    }
    expect((await rawRequest(server.http.port, `/${'a'.repeat(9000)}`)).status).toBe(414);
  });

  it('answers garbage on the socket with 400 and stays up', async () => {
    const raw = await new Promise<string>((resolve) => {
      const socket = connect({ host: '127.0.0.1', port: server.http.port });
      const chunks: Buffer[] = [];
      socket.on('connect', () => socket.write('\u0000\u0001 not http at all\r\n\r\n'));
      socket.on('data', (c: Buffer) => chunks.push(c));
      socket.on('error', () => {});
      socket.on('close', () => resolve(Buffer.concat(chunks).toString('latin1')));
    });
    expect(raw).toMatch(/^HTTP\/1\.1 400/);
    expect((await get('/healthz')).status).toBe(200);
  });
});

describe('http server: unbuilt client and rate limits', () => {
  it('says plainly when the web client has not been built', async () => {
    const empty = await mkdtemp(join(tmpdir(), 'gopherhole-empty-'));
    const server = await startTestServer({}, { webRoot: join(empty, 'dist'), benchRoot: join(empty, 'results') });
    try {
      for (const path of ['/', '/browse/x', '/assets/index-abc.js']) {
        const res = await fetch(`${server.base}${path}`);
        expect([404, 503]).toContain(res.status);
        expect(await res.text()).toMatch(/has not been built/);
      }
      expect((await fetch(`${server.base}/api/info`)).status).toBe(200);
      expect((await fetch(`${server.base}/api/replay`)).status).toBe(404);
    } finally {
      await server.close();
      await rm(empty, { recursive: true, force: true });
    }
  });

  it('rate limits the API per client, and trusts X-Forwarded-For only when told to', async () => {
    let now = 5_000_000;
    const untrusting = await startTestServer({ http: { rateLimit: 2 } }, { now: () => now });
    const trusting = await startTestServer({ http: { rateLimit: 2, trustProxy: true } }, { now: () => now });
    try {
      const call = (s: TestServer, ip?: string) =>
        fetch(`${s.base}/api/info`, ip === undefined ? {} : { headers: { 'X-Forwarded-For': `198.51.100.1, ${ip}` } });
      // Not trusted: the header changes nothing.
      expect((await call(untrusting, '203.0.113.1')).status).toBe(200);
      expect((await call(untrusting, '203.0.113.2')).status).toBe(200);
      const limited = await call(untrusting, '203.0.113.3');
      expect(limited.status).toBe(429);
      expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
      expect(((await limited.json()) as { error: string }).error).toMatch(/too many requests/i);
      // Static files and the health check are not limited.
      expect((await fetch(`${untrusting.base}/healthz`)).status).toBe(200);
      now += 30_000;
      expect((await call(untrusting)).status).toBe(200);

      // Trusted: the last entry is the client.
      for (let i = 0; i < 2; i++) expect((await call(trusting, '203.0.113.1')).status).toBe(200);
      expect((await call(trusting, '203.0.113.1')).status).toBe(429);
      expect((await call(trusting, '203.0.113.2')).status).toBe(200);
      expect((await fetch(`${trusting.base}/mcp`, { method: 'POST', headers: { 'X-Forwarded-For': '203.0.113.1' } })).status).toBe(429);
    } finally {
      await untrusting.close();
      await trusting.close();
    }
  });
});

describe('the menu items the API returns', () => {
  it('parse back from the wire text', async () => {
    const server = await startTestServer();
    try {
      const view = (await (await fetch(`${server.base}/api/resolve?selector=demo/`)).json()) as ResolveView;
      expect(view.kind).toBe('menu');
      if (view.kind === 'menu') expect(parseMenu(view.wire).items).toEqual(view.items);
    } finally {
      await server.close();
    }
  });
});
