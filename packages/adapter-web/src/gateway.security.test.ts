/**
 * The request-forgery guard and the upstream limits, exercised through `resolve`.
 * Every failure must be a type 3 item, and a refused address must never be contacted.
 */
import { describe, expect, it } from 'vitest';
import { html, settle } from './testing/fakes';
import { expectFailure, pageUrls, setup } from './testing/harness';

const PAGE = 'en.wikipedia.org/wiki/Gopher';
const PAGE_URL = 'https://en.wikipedia.org/wiki/Gopher';

/** One address from every blocked range, IPv4-mapped forms included. */
const PRIVATE = [
  '0.0.0.0',
  '10.1.2.3',
  '100.64.1.1',
  '127.0.0.1',
  '169.254.169.254',
  '172.20.0.5',
  '192.0.0.8',
  '192.0.2.10',
  '192.88.99.2',
  '192.168.1.1',
  '198.18.5.5',
  '198.51.100.1',
  '203.0.113.50',
  '224.0.0.251',
  '240.1.1.1',
  '255.255.255.255',
  '::',
  '::1',
  '::127.0.0.1',
  'fe80::1',
  'fc00::5',
  'fd00:ec2::254',
  'ff02::1',
  '100::1',
  '64:ff9b:1::1',
  '2001::1',
  '2001:db8::1',
  '2002:a00:1::1',
  '3fff::1',
  '::ffff:127.0.0.1',
  '::ffff:7f00:1',
  '::ffff:10.0.0.1',
  '::ffff:169.254.169.254',
  '::ffff:a9fe:a9fe',
  '0:0:0:0:0:ffff:c0a8:101',
  '64:ff9b::a00:1',
];

describe('request-forgery guard', () => {
  it.each(PRIVATE)('refuses a host that resolves to %s, without connecting', async (address) => {
    const { net, gateway } = setup();
    net.dns('en.wikipedia.org', [address]);
    net.route(PAGE_URL, html('Gopher'));
    expectFailure(await gateway.resolve(PAGE), /private address/);
    expect(net.requests).toHaveLength(0);
  });

  it('refuses a host whose DNS answer mixes public and private addresses', async () => {
    const { net, gateway } = setup();
    net.dns('en.wikipedia.org', ['208.80.154.224', '10.0.0.7', '2620:0:862:ed1a::1']);
    net.route(PAGE_URL, html('Gopher'));
    expectFailure(await gateway.resolve(PAGE), /private address/);
    expect(net.requests).toHaveLength(0);
  });

  it('hands the transport exactly the addresses it checked, and the URL keeps the hostname', async () => {
    const { net, gateway } = setup();
    net.dns('en.wikipedia.org', ['208.80.154.224', '2620:0:862:ed1a::1']);
    net.route(PAGE_URL, html('Gopher'));
    const res = await gateway.resolve(PAGE);
    expect(res.kind).toBe('menu');
    const page = net.requests.find((r) => r.url === PAGE_URL);
    expect(page?.addresses).toEqual([
      { address: '208.80.154.224', family: 4 },
      { address: '2620:0:862:ed1a::1', family: 6 },
    ]);
    expect(new URL(page?.url ?? '').hostname).toBe('en.wikipedia.org');
  });

  it('re-checks every hop: a name that rebinds to a private address mid-redirect is refused', async () => {
    const { net, gateway } = setup();
    // Lookup 1 (page) and 2 (robots.txt) answer public; lookup 3 (the redirect hop) private.
    net.dns('en.wikipedia.org', { sequence: [['208.80.154.224'], ['208.80.154.224'], ['127.0.0.1']] });
    net.route(PAGE_URL, { status: 302, headers: { location: '/wiki/Next' } });
    net.route('https://en.wikipedia.org/wiki/Next', html('Next'));
    expectFailure(await gateway.resolve(PAGE), /private address/);
    expect(pageUrls(net)).toEqual([PAGE_URL]);
    // The request that did go out was pinned to the public answer checked for it.
    expect(net.requests.find((r) => r.url === PAGE_URL)?.addresses).toEqual([{ address: '208.80.154.224', family: 4 }]);
  });

  it('refuses a redirect to a private address', async () => {
    const { net, gateway } = setup();
    net.dns('docs.python.org', ['10.0.0.1']);
    net.route(PAGE_URL, { status: 301, headers: { location: 'https://docs.python.org/internal' } });
    expectFailure(await gateway.resolve(PAGE), /docs\.python\.org points to a private address/);
    expect(net.requests.map((r) => r.url)).not.toContain('https://docs.python.org/internal');
  });

  it('refuses a redirect to a host off the allowlist, without even resolving it', async () => {
    const { net, gateway } = setup();
    net.route(PAGE_URL, { status: 302, headers: { location: 'https://metadata.evil.example/latest' } });
    expectFailure(await gateway.resolve(PAGE), /redirects to metadata\.evil\.example/);
    expect(net.lookups).not.toContain('metadata.evil.example');
  });

  it('refuses redirects to http, to IP literals, to other ports and with credentials', async () => {
    for (const location of [
      'http://en.wikipedia.org/wiki/Other',
      'https://127.0.0.1/',
      'https://[::1]/',
      'https://169.254.169.254/latest/meta-data/',
      'https://en.wikipedia.org:8443/',
      'https://user:pass@en.wikipedia.org/',
      'gopher://en.wikipedia.org/',
      'file:///etc/passwd',
    ]) {
      const { net, gateway } = setup();
      net.route(PAGE_URL, { status: 307, headers: { location } });
      expectFailure(await gateway.resolve(PAGE), /redirect/);
      expect(pageUrls(net), location).toEqual([PAGE_URL]);
    }
  });

  it('follows up to three redirects, each re-checked, and refuses the fourth', async () => {
    const chain = (n: number) => {
      const { net, gateway } = setup();
      for (let i = 0; i < n; i++) {
        net.route(`https://en.wikipedia.org/r${i}`, { status: 302, headers: { location: `/r${i + 1}` } });
      }
      net.route(`https://en.wikipedia.org/r${n}`, html('End'));
      return { net, gateway };
    };
    const ok = chain(3);
    const res = await ok.gateway.resolve('en.wikipedia.org/r0');
    expect(res.kind).toBe('menu');
    expect(res.sourceUrl).toBe('https://en.wikipedia.org/r3');
    expect(ok.net.lookups.filter((h) => h === 'en.wikipedia.org').length).toBeGreaterThanOrEqual(4);

    const tooMany = chain(4);
    expectFailure(await tooMany.gateway.resolve('en.wikipedia.org/r0'), /Too many redirects/);
    expect(pageUrls(tooMany.net)).toHaveLength(4);
  });

  it('stops a redirect loop', async () => {
    const { net, gateway } = setup();
    net.route('https://en.wikipedia.org/a', { status: 302, headers: { location: '/b' } });
    net.route('https://en.wikipedia.org/b', { status: 302, headers: { location: '/a' } });
    expectFailure(await gateway.resolve('en.wikipedia.org/a'), /Too many redirects/);
  });

  it('sends GET over HTTPS with no cookies, credentials or auth headers', async () => {
    const { net, gateway } = setup();
    net.route(PAGE_URL, {
      status: 200,
      headers: { 'content-type': 'text/html', 'set-cookie': 'session=abc' },
      body: '<title>T</title><a href="/wiki/Next">next</a>',
    });
    net.route('https://en.wikipedia.org/wiki/Next', html('Next'));
    await gateway.resolve(PAGE);
    await gateway.resolve('en.wikipedia.org/wiki/Next');
    expect(net.requests.length).toBeGreaterThanOrEqual(3);
    for (const req of net.requests) {
      expect(req.url.startsWith('https://')).toBe(true);
      expect(Object.keys(req.headers).sort()).toEqual(['accept', 'accept-encoding', 'user-agent']);
      expect(req.headers['user-agent']).toMatch(/Gopherhole/);
      expect(req.headers['user-agent']).not.toMatch(/@/);
    }
  });

  it('never fetches a host off the allowlist, whatever the selector looks like', async () => {
    const { net, gateway } = setup();
    for (const s of [
      'example.com/',
      'en.wikipedia.org.evil.com/',
      'en.wikipedia.org@evil.com/',
      '169.254.169.254/latest',
      'localhost/',
      'gopher.test/',
    ]) {
      expectFailure(await gateway.resolve(s));
    }
    // An external link is answered with a note, never fetched.
    expect((await gateway.resolve('URL:https://example.com/')).kind).toBe('text');
    expect(net.requests).toHaveLength(0);
    expect(net.lookups).toHaveLength(0);
  });
});

describe('upstream limits', () => {
  it('refuses a body whose declared length passes 2 MB, before reading it', async () => {
    const { net, gateway } = setup();
    net.route(PAGE_URL, {
      status: 200,
      headers: { 'content-type': 'text/html', 'content-length': String(2 * 1024 * 1024 + 1) },
      body: '<title>x</title>',
    });
    expectFailure(await gateway.resolve(PAGE), /larger than 2 MB/);
    expect(net.open).toBe(0);
  });

  it('stops reading a streamed body as soon as it passes 2 MB', async () => {
    const { net, gateway } = setup();
    const chunk = new Uint8Array(512 * 1024).fill(0x61);
    let pulled = 0;
    net.route(PAGE_URL, {
      status: 200,
      headers: { 'content-type': 'text/html' }, // no content-length: only streaming can tell
      body: function* () {
        for (let i = 0; i < 100; i++) {
          pulled++;
          yield chunk;
        }
      },
    });
    expectFailure(await gateway.resolve(PAGE), /larger than 2 MB/);
    expect(pulled).toBe(5); // four chunks make exactly 2 MB; the fifth passes the cap
    expect(net.open).toBe(0);
  });

  it('accepts a body of exactly 2 MB', async () => {
    const { net, gateway } = setup();
    const body = `<title>Big</title>${'a'.repeat(2 * 1024 * 1024 - '<title>Big</title>'.length)}`;
    net.route(PAGE_URL, { status: 200, headers: { 'content-type': 'text/html' }, body: [body] });
    const res = await gateway.resolve(PAGE);
    expect(res.kind).toBe('menu');
    if (res.kind === 'menu') expect(res.menu.items[0]?.display).toBe('Big');
  });

  it('honours a smaller configured cap', async () => {
    const { net, gateway } = setup({ config: { maxBodyBytes: 100 } });
    net.route(PAGE_URL, { status: 200, headers: { 'content-type': 'text/html' }, body: ['x'.repeat(60), 'y'.repeat(60)] });
    expectFailure(await gateway.resolve(PAGE), /larger than 100 bytes/);
  });

  it('times out after 10 seconds when the server never answers', async () => {
    const { net, clock, gateway } = setup();
    net.route(PAGE_URL, { hang: true });
    const pending = gateway.resolve(PAGE);
    await settle();
    clock.advance(9_999);
    await settle();
    let done = false;
    void pending.then(() => {
      done = true;
    });
    await settle();
    expect(done).toBe(false);
    clock.advance(1);
    expectFailure(await pending, /did not answer within 10 seconds/);
  });

  it('times out when the body stalls, and releases the connection', async () => {
    const { net, clock, gateway } = setup();
    net.route(PAGE_URL, { status: 200, headers: { 'content-type': 'text/html' }, body: ['<title>x'], hangBody: true });
    const pending = gateway.resolve(PAGE);
    await settle();
    clock.advance(10_000);
    expectFailure(await pending, /did not answer within 10 seconds/);
    await settle();
    expect(net.open).toBe(0);
  });

  it('counts the whole fetch, redirects included, against one deadline', async () => {
    const { net, clock, gateway } = setup();
    net.route(PAGE_URL, { status: 302, headers: { location: '/wiki/Slow' } });
    net.route('https://en.wikipedia.org/wiki/Slow', { hang: true });
    const pending = gateway.resolve(PAGE);
    await settle();
    clock.advance(10_000);
    expectFailure(await pending, /did not answer/);
  });

  it('closes a response that arrives after the deadline', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    // This transport ignores the abort signal and answers late, the worst case.
    const { net, clock, gateway } = setup({
      transport: (base) => async (req) => {
        if (!req.url.endsWith('/robots.txt')) await gate;
        return base(req);
      },
    });
    net.route(PAGE_URL, html('Late'));
    const pending = gateway.resolve(PAGE);
    await settle();
    clock.advance(10_000);
    expectFailure(await pending, /did not answer/);
    release();
    await settle();
    expect(net.closed).toBeGreaterThanOrEqual(2); // robots.txt and the late page
    expect(net.open).toBe(0);
  });

  it('reports DNS failure, refused connections and HTTP errors as type 3 items', async () => {
    const dnsFail = setup();
    dnsFail.net.dns('en.wikipedia.org', new Error('getaddrinfo ENOTFOUND en.wikipedia.org'));
    expectFailure(await dnsFail.gateway.resolve(PAGE), /^Could not find en\.wikipedia\.org\.$/);

    const empty = setup();
    empty.net.dns('en.wikipedia.org', []);
    expectFailure(await empty.gateway.resolve(PAGE), /Could not find/);

    const refused = setup();
    refused.net.route(PAGE_URL, { refuse: true });
    expectFailure(await refused.gateway.resolve(PAGE), /^Could not connect to en\.wikipedia\.org\.$/);

    for (const [status, reason] of [
      [404, /no page at this address \(HTTP 404\)/],
      [410, /HTTP 410/],
      [403, /refused the request \(HTTP 403\)/],
      [429, /slow down/],
      [503, /had an error \(HTTP 503\)/],
      [304, /HTTP status 304/],
      [302, /HTTP status 302/], // a redirect without a Location header
    ] as const) {
      const { net, gateway } = setup();
      net.route(PAGE_URL, { status, headers: {}, body: 'nope' });
      expectFailure(await gateway.resolve(PAGE), reason);
    }
  });
});

describe('content handling', () => {
  it('refuses content that is neither HTML nor plain text', async () => {
    for (const [type, reason] of [
      ['image/png', /this is image\/png/],
      ['application/json', /this is application\/json/],
      ['application/pdf', /this is application\/pdf/],
      ['text/html\u0000evil', /unknown format/],
      ['', /unknown format/],
    ] as const) {
      const { net, gateway } = setup();
      net.route(PAGE_URL, { status: 200, headers: { 'content-type': type }, body: '{}' });
      expectFailure(await gateway.resolve(PAGE), reason);
    }
  });

  it('refuses a body with no content type that looks binary, and reads one that looks like text', async () => {
    const binary = setup();
    binary.net.route(PAGE_URL, { status: 200, headers: {}, body: [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0])] });
    expectFailure(await binary.gateway.resolve(PAGE), /binary data/);

    const text = setup();
    text.net.route(PAGE_URL, { status: 200, headers: {}, body: '<title>No header</title>' });
    const res = await text.gateway.resolve(PAGE);
    expect(res.kind === 'menu' && res.menu.items[0]?.display).toBe('No header');
  });

  it('refuses a compressed answer it did not ask for', async () => {
    const { net, gateway } = setup();
    net.route(PAGE_URL, { status: 200, headers: { 'content-type': 'text/html', 'content-encoding': 'gzip' }, body: 'x' });
    expectFailure(await gateway.resolve(PAGE), /compressed/);
  });

  it('decodes by the declared charset', async () => {
    const { net, gateway } = setup();
    // "Café" in windows-1252: the é is the single byte 0xE9.
    net.route(PAGE_URL, {
      status: 200,
      headers: { 'content-type': 'text/html; charset=windows-1252' },
      body: [new Uint8Array([...Buffer.from('<title>Caf', 'latin1'), 0xe9, ...Buffer.from('</title>', 'latin1')])],
    });
    const res = await gateway.resolve(PAGE);
    expect(res.kind === 'menu' && res.menu.items[0]?.display).toBe('Café');
  });

  it('turns plain text into a menu that opens a text document', async () => {
    const { net, gateway } = setup();
    net.route('https://www.rfc-editor.org/rfc/rfc1436.txt', {
      status: 200,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
      body: 'Network Working Group\r\n\r\nThe Internet Gopher Protocol\r\n.\r\n',
    });
    const menu = await gateway.resolve('www.rfc-editor.org/rfc/rfc1436.txt');
    expect(menu.kind).toBe('menu');
    if (menu.kind !== 'menu') return;
    const doc = menu.menu.items.find((i) => i.type === '0');
    expect(doc?.selector).toBe('www.rfc-editor.org/rfc/rfc1436.txt#text');
    const text = await gateway.resolve(doc?.selector ?? '');
    expect(text).toMatchObject({ kind: 'text', doc: { lines: ['Network Working Group', '', 'The Internet Gopher Protocol', '.'] } });
  });

  it('strips terminal control sequences from plain text', async () => {
    const { net, gateway } = setup();
    net.route('https://www.rfc-editor.org/x.txt', {
      status: 200,
      headers: { 'content-type': 'text/plain' },
      body: 'safe\u001b[2Jline\u0000\u0007\tend',
    });
    const text = await gateway.resolve('www.rfc-editor.org/x.txt#text');
    expect(text).toMatchObject({ kind: 'text', doc: { lines: ['safe[2Jline\tend'] } });
  });
});

describe('per-host politeness', () => {
  it('runs at most two requests at once per host and queues the rest', async () => {
    const gates: (() => void)[] = [];
    let inFlight = 0;
    let peak = 0;
    const { net, gateway } = setup({
      transport: (base) => async (req) => {
        inFlight++;
        peak = Math.max(peak, inFlight);
        await new Promise<void>((r) => gates.push(r));
        inFlight--;
        return base(req);
      },
    });
    for (let i = 0; i < 5; i++) net.route(`https://en.wikipedia.org/p${i}`, html(`P${i}`));
    const all = Promise.all([0, 1, 2, 3, 4].map((i) => gateway.resolve(`en.wikipedia.org/p${i}`)));
    for (let round = 0; round < 20; round++) {
      await settle();
      expect(gates.length).toBeLessThanOrEqual(2);
      gates.splice(0).forEach((open) => open());
    }
    const results = await all;
    expect(results.map((r) => r.kind === 'menu' && r.menu.items[0]?.display)).toEqual(['P0', 'P1', 'P2', 'P3', 'P4']);
    expect(peak).toBe(2);
  });

  it('refuses new work for a host whose queue is full, and does not cache that refusal', async () => {
    const { net, gateway } = setup({ tuning: { perHostConcurrency: 1, perHostQueue: 1 } });
    net.route('https://en.wikipedia.org/robots.txt', { status: 404 });
    net.route('https://en.wikipedia.org/a', { hang: true });
    net.route('https://en.wikipedia.org/b', { hang: true });
    net.route('https://en.wikipedia.org/c', html('C'));
    void gateway.resolve('en.wikipedia.org/a');
    await settle();
    void gateway.resolve('en.wikipedia.org/b');
    await settle();
    expectFailure(await gateway.resolve('en.wikipedia.org/c'), /busy/);
  });
});
