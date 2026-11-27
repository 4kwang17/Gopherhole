import { connect, type Socket } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { MIN_BUDGET_TOKENS, parseMenu, parseText, serializeMenu, serializeText, type MenuItem } from '@gopherhole/core';
import type { Gateway } from '@gopherhole/adapter-web';
import { createGopherDaemon } from './gopher';
import { createRateLimiter } from './rate-limit';
import { errorLog, gopherExchange, gopherGet, PUBLIC_PORT, startTestServer, type TestServer } from './testing/harness';

function onlyError(text: string): string {
  expect(text.endsWith('.\r\n')).toBe(true);
  const items = parseMenu(text).items;
  expect(items).toHaveLength(1);
  expect(items[0]?.type).toBe('3');
  return items[0]?.display ?? '';
}

function terminatedOnce(text: string): void {
  const lines = text.split('\r\n');
  expect(lines.at(-1)).toBe('');
  expect(lines.at(-2)).toBe('.');
  expect(lines.slice(0, -2)).not.toContain('.');
}

/** Breadth-first walk of the demo site over Gopher until an item of `type` turns up. */
async function findItem(port: number, type: string, limit = 25): Promise<MenuItem> {
  const queue = ['demo/'];
  const seen = new Set(queue);
  for (let i = 0; i < limit && queue.length > 0; i++) {
    const selector = queue.shift() as string;
    const items = parseMenu(await gopherGet(port, selector)).items;
    const hit = items.find((item) => item.type === type);
    if (hit) return hit;
    for (const item of items) {
      if (item.type === '1' && !seen.has(item.selector)) {
        seen.add(item.selector);
        queue.push(item.selector);
      }
    }
  }
  throw new Error(`no type ${type} item found`);
}

/** The continuation selector of the first demo node that does not fit the smallest budget. */
async function findContinuation(server: TestServer): Promise<string> {
  const queue = ['demo/'];
  const seen = new Set(queue);
  for (let i = 0; i < 40 && queue.length > 0; i++) {
    const selector = queue.shift() as string;
    const cut = await server.gateway.resolve(selector, { maxTokens: MIN_BUDGET_TOKENS });
    if (cut.next !== undefined) return cut.next;
    const full = await server.gateway.resolve(selector);
    if (full.kind !== 'menu') continue;
    for (const item of full.menu.items) {
      if ((item.type === '1' || item.type === '0') && !seen.has(item.selector)) {
        seen.add(item.selector);
        queue.push(item.selector);
      }
    }
  }
  throw new Error('no demo node is larger than the smallest budget');
}

describe('gopher daemon: requests', () => {
  let server: TestServer;
  const log = errorLog();
  beforeAll(async () => {
    server = await startTestServer({}, { logError: log.logError });
  });
  afterAll(() => server.close());
  afterEach(() => expect(log.entries).toEqual([]));

  it('answers an empty line with the root menu, pointing at the public host and port', async () => {
    const text = await gopherGet(server.gopherPort, '');
    terminatedOnce(text);
    const items = parseMenu(text).items;
    const demo = items.find((item) => item.type === '1' && item.selector.startsWith('demo'));
    expect(demo).toBeDefined();
    expect(demo?.host).toBe('localhost');
    expect(demo?.port).toBe(PUBLIC_PORT);
    expect(items.some((item) => item.type === '0' && item.selector === 'about')).toBe(true);
  });

  it('accepts a bare LF, a lone CR and a leading slash', async () => {
    const root = await gopherGet(server.gopherPort, '');
    expect((await gopherExchange(server.gopherPort, '\n')).text).toBe(root);
    expect((await gopherExchange(server.gopherPort, '\r')).text).toBe(root);
    const demo = await gopherGet(server.gopherPort, 'demo/');
    expect((await gopherExchange(server.gopherPort, '/demo/\n')).text).toBe(demo);
  });

  it('serves a page menu and a text document', async () => {
    const menu = await gopherGet(server.gopherPort, 'demo/');
    terminatedOnce(menu);
    expect(parseMenu(menu).items.filter((item) => item.type === '1').length).toBeGreaterThan(2);

    const doc = await findItem(server.gopherPort, '0');
    const text = await gopherGet(server.gopherPort, doc.selector);
    terminatedOnce(text);
    const expected = await server.gateway.resolve(doc.selector);
    expect(expected.kind).toBe('text');
    if (expected.kind === 'text') expect(text).toBe(serializeText(expected.doc));
    expect(parseText(text).lines.length).toBeGreaterThan(0);
  });

  it('runs a search sent after a TAB, and ignores Gopher+ fields', async () => {
    const search = await findItem(server.gopherPort, '7');
    const results = await gopherGet(server.gopherPort, search.selector, 'ferry');
    terminatedOnce(results);
    const items = parseMenu(results).items;
    expect(items.some((item) => item.type === '3')).toBe(false);
    expect(items.length).toBeGreaterThan(0);
    // Gopher+ clients add a third field to a search, and a `+` field to anything else.
    expect(await gopherGet(server.gopherPort, search.selector, 'ferry\t+')).toBe(results);
    expect(await gopherGet(server.gopherPort, 'demo/', '+')).toBe(await gopherGet(server.gopherPort, 'demo/'));
    expect(await gopherGet(server.gopherPort, 'demo/', '$')).toBe(await gopherGet(server.gopherPort, 'demo/'));
  });

  it('serves the continuation of a response a budget cut short', async () => {
    const next = await findContinuation(server);
    const text = await gopherGet(server.gopherPort, next);
    terminatedOnce(text);
    const direct = await server.gateway.resolve(next);
    expect(direct.kind === 'menu' && direct.menu.items.some((item) => item.type === '3')).toBe(false);
    expect(text).toBe(direct.kind === 'menu' ? serializeMenu(direct.menu) : serializeText(direct.doc));
  });

  it('answers an unknown selector with a type 3 item', async () => {
    const display = onlyError(await gopherGet(server.gopherPort, 'no-such-site.example/x'));
    expect(display).not.toMatch(/Error:|\bat \S+ \(|ECONN|undefined/);
  });

  it('still delivers the whole answer when the client half-closes after its request', async () => {
    const expected = await gopherGet(server.gopherPort, 'demo/');
    expect((await gopherExchange(server.gopherPort, 'demo/\r\n', { end: true })).text).toBe(expected);
    // No line ending at all, then EOF: what was sent is the request.
    expect((await gopherExchange(server.gopherPort, 'demo/', { end: true })).text).toBe(expected);
  });

  it('takes a request line split over many small writes', async () => {
    const expected = await gopherGet(server.gopherPort, 'demo/');
    const parts = [...'demo/'].concat(['\r', '\n']);
    const socket = connect({ host: '127.0.0.1', port: server.gopherPort });
    const chunks: Buffer[] = [];
    socket.on('data', (c: Buffer) => chunks.push(c));
    socket.on('error', () => {});
    const closed = new Promise<void>((resolve) => socket.on('close', () => resolve()));
    await new Promise<void>((resolve) => socket.on('connect', () => resolve()));
    for (const part of parts) {
      if (socket.writable) socket.write(part);
      await new Promise((r) => setTimeout(r, 5));
    }
    await closed;
    expect(Buffer.concat(chunks).toString('utf8')).toBe(expected);
  });
});

describe('gopher daemon: hostile input', () => {
  let server: TestServer;
  const log = errorLog();
  beforeAll(async () => {
    server = await startTestServer(
      {},
      { logError: log.logError, gopherLimits: { requestTimeoutMs: 300, maxConnectionsPerClient: 4, maxLineBytes: 1024 } },
    );
  });
  afterAll(() => server.close());
  afterEach(async () => {
    expect(log.entries).toEqual([]);
    // Whatever the test did, the daemon still answers.
    expect(parseMenu(await gopherGet(server.gopherPort, '')).items.length).toBeGreaterThan(3);
  });

  it('refuses an over-long request line, with or without a line ending', async () => {
    expect(onlyError((await gopherExchange(server.gopherPort, 'a'.repeat(5000))).text)).toMatch(/too long/i);
    expect(onlyError((await gopherExchange(server.gopherPort, `${'b'.repeat(1025)}\r\n`)).text)).toMatch(/too long/i);
    // A line exactly at the limit is a request, not an error about length.
    expect(onlyError((await gopherExchange(server.gopherPort, `${'c'.repeat(1024)}\r\n`)).text)).not.toMatch(/too long/i);
  });

  it('refuses NUL and control bytes', async () => {
    expect(onlyError((await gopherExchange(server.gopherPort, 'demo/\u0000x\r\n')).text)).toMatch(/control/i);
    expect(onlyError((await gopherExchange(server.gopherPort, '\u001b[31mdemo/\r\n')).text)).toMatch(/control/i);
    expect(onlyError((await gopherExchange(server.gopherPort, 'demo/\u007f\r\n')).text)).toMatch(/control/i);
  });

  it('survives bytes that are not UTF-8', async () => {
    const { text } = await gopherExchange(server.gopherPort, Buffer.from([0xff, 0xfe, 0xc3, 0x28, 0x0d, 0x0a]));
    onlyError(text);
  });

  it('times out a client that never ends its line, and one that sends nothing', async () => {
    const started = Date.now();
    expect(onlyError((await gopherExchange(server.gopherPort, 'demo/')).text)).toMatch(/timed out/i);
    expect(onlyError((await gopherExchange(server.gopherPort, null)).text)).toMatch(/timed out/i);
    expect(Date.now() - started).toBeGreaterThanOrEqual(500);
  });

  it('copes with clients that close early', async () => {
    // Before the line ends, right after the request, and with a reset.
    for (const payload of ['dem', 'demo/\r\n', '']) {
      const socket = connect({ host: '127.0.0.1', port: server.gopherPort });
      socket.on('error', () => {});
      await new Promise<void>((resolve) => socket.on('connect', () => resolve()));
      if (payload !== '') socket.write(payload);
      socket.destroy();
    }
    const reset = connect({ host: '127.0.0.1', port: server.gopherPort });
    reset.on('error', () => {});
    await new Promise<void>((resolve) => reset.on('connect', () => resolve()));
    reset.write('demo/\r\n');
    reset.resetAndDestroy();
    await new Promise((r) => setTimeout(r, 100));
  });

  it('caps connections per client and refuses the rest at once', async () => {
    const idle: Socket[] = [];
    for (let i = 0; i < 4; i++) {
      const socket = connect({ host: '127.0.0.1', port: server.gopherPort });
      socket.on('error', () => {});
      idle.push(socket);
      await new Promise<void>((resolve) => socket.on('connect', () => resolve()));
    }
    await new Promise((r) => setTimeout(r, 30));
    const refused = await gopherExchange(server.gopherPort, '\r\n', { timeoutMs: 200 });
    expect(onlyError(refused.text)).toMatch(/too many open connections/i);
    for (const socket of idle) socket.destroy();
    await new Promise((r) => setTimeout(r, 50));
  });

  it('drops a client that keeps sending after its request', async () => {
    const socket = connect({ host: '127.0.0.1', port: server.gopherPort });
    socket.on('error', () => {});
    await new Promise<void>((resolve) => socket.on('connect', () => resolve()));
    socket.write('demo/\r\n');
    const junk = Buffer.alloc(16 * 1024, 0x61);
    const closed = new Promise<void>((resolve) => socket.on('close', () => resolve()));
    const flood = setInterval(() => {
      if (!socket.destroyed) socket.write(junk);
    }, 1);
    await closed;
    clearInterval(flood);
  });
});

describe('gopher daemon: load and limits', () => {
  it('answers many connections at once', async () => {
    const server = await startTestServer({}, { gopherLimits: { maxConnectionsPerClient: 64, maxConnections: 64 } });
    try {
      const answers = await Promise.all(Array.from({ length: 48 }, () => gopherGet(server.gopherPort, 'demo/')));
      expect(new Set(answers).size).toBe(1);
      expect(parseMenu(answers[0] as string).items.length).toBeGreaterThan(3);
    } finally {
      await server.close();
    }
  });

  it('refuses connections over the global cap', async () => {
    const server = await startTestServer({}, { gopherLimits: { maxConnections: 3, maxConnectionsPerClient: 100, requestTimeoutMs: 2000 } });
    const idle: Socket[] = [];
    try {
      for (let i = 0; i < 3; i++) {
        const socket = connect({ host: '127.0.0.1', port: server.gopherPort });
        socket.on('error', () => {});
        idle.push(socket);
        await new Promise<void>((resolve) => socket.on('connect', () => resolve()));
      }
      await new Promise((r) => setTimeout(r, 30));
      expect(onlyError((await gopherExchange(server.gopherPort, '\r\n', { timeoutMs: 500 })).text)).toMatch(/busy/i);
    } finally {
      for (const socket of idle) socket.destroy();
      await server.close();
    }
  });

  it('rate limits each client', async () => {
    let now = 1_000_000;
    const server = await startTestServer({ gopher: { rateLimit: 3 } }, { now: () => now });
    try {
      for (let i = 0; i < 3; i++) expect(parseMenu(await gopherGet(server.gopherPort, '')).items.length).toBeGreaterThan(3);
      expect(onlyError(await gopherGet(server.gopherPort, ''))).toMatch(/too many requests/i);
      now += 20_000; // one token back at 3 a minute
      expect(parseMenu(await gopherGet(server.gopherPort, '')).items.length).toBeGreaterThan(3);
      expect(onlyError(await gopherGet(server.gopherPort, ''))).toMatch(/too many requests/i);
    } finally {
      await server.close();
    }
  });

  it('reads the client address from a PROXY protocol v1 header when told to', async () => {
    const server = await startTestServer({ gopher: { rateLimit: 1, proxyProtocol: true } });
    try {
      const demo = await server.gateway.resolve('demo/');
      expect(demo.kind).toBe('menu');
      const first = await gopherExchange(server.gopherPort, 'PROXY TCP4 203.0.113.7 10.0.0.1 51000 70\r\ndemo/\r\n');
      expect(parseMenu(first.text).items.length).toBeGreaterThan(3);
      // Same client again: over its limit. Another client, in a header split mid-CRLF: fine.
      expect(onlyError((await gopherExchange(server.gopherPort, 'PROXY TCP4 203.0.113.7 10.0.0.1 51001 70\r\n\r\n')).text)).toMatch(/too many requests/i);
      const split = await gopherExchange(server.gopherPort, ['PROXY TCP6 2001:db8::1 2001:db8::2 51002 70\r', '\ndemo/\r\n']);
      expect(split.text).toBe(first.text);
      // Without the header, or with a forged-looking one, nothing is served.
      expect(onlyError((await gopherExchange(server.gopherPort, 'demo/\r\n')).text)).toMatch(/PROXY/);
      expect(onlyError((await gopherExchange(server.gopherPort, 'PROXY TCP4 not-an-ip 10.0.0.1 1 70\r\ndemo/\r\n')).text)).toMatch(/PROXY/);
    } finally {
      await server.close();
    }
  });
});

describe('gopher daemon: write bound', () => {
  it('drops a client that does not take its answer within the write timeout', async () => {
    const big = Array.from({ length: 200_000 }, (_, i) => `line ${i} ${'x'.repeat(80)}`);
    const gateway = {
      config: { gopherHost: 'localhost', gopherPort: 70 },
      resolve: async () => ({ kind: 'text', selector: 'big', doc: { lines: big } }),
    } as unknown as Gateway;
    const daemon = createGopherDaemon({
      gateway,
      limiter: createRateLimiter({ perMinute: 0 }),
      proxyProtocol: false,
      limits: { writeTimeoutMs: 300 },
    });
    await new Promise<void>((resolve) => daemon.server.listen(0, '127.0.0.1', () => resolve()));
    const port = (daemon.server.address() as { port: number }).port;
    const connections = () => new Promise<number>((resolve) => daemon.server.getConnections((_e, n) => resolve(n)));
    const socket = connect({ host: '127.0.0.1', port });
    try {
      socket.on('error', () => {});
      socket.pause(); // never read
      await new Promise<void>((resolve) => socket.on('connect', () => resolve()));
      socket.write('big\r\n');
      await new Promise((r) => setTimeout(r, 100));
      expect(await connections()).toBe(1);
      // The server's side is gone soon after the write timeout, though the client never read.
      const started = Date.now();
      while ((await connections()) > 0 && Date.now() - started < 3000) await new Promise((r) => setTimeout(r, 25));
      expect(await connections()).toBe(0);
    } finally {
      socket.destroy();
      await daemon.close();
    }
  });
});
