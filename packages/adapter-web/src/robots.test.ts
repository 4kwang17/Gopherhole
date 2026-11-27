import { describe, expect, it } from 'vitest';
import { interpretRobots, isAllowedBy } from './robots';
import { html, settle } from './testing/fakes';
import { expectFailure, pageUrls, setup } from './testing/harness';

const ROBOTS = 'https://en.wikipedia.org/robots.txt';
const PAGE = 'en.wikipedia.org/wiki/Gopher';
const PAGE_URL = 'https://en.wikipedia.org/wiki/Gopher';

const robotsTxt = (body: string) => ({ status: 200, headers: { 'content-type': 'text/plain' }, body });

describe('robots.txt rules', () => {
  const result = (status: number, body = '') => ({
    url: new URL(ROBOTS),
    status,
    headers: {},
    body: new TextEncoder().encode(body),
  });

  it('applies the Gopherhole group, falling back to *', () => {
    const own = interpretRobots(ROBOTS, result(200, 'User-agent: *\nDisallow: /\n\nUser-agent: Gopherhole\nAllow: /wiki/\nDisallow: /\n'));
    expect(isAllowedBy(own, 'https://en.wikipedia.org/wiki/A')).toBe(true);
    expect(isAllowedBy(own, 'https://en.wikipedia.org/w/index.php')).toBe(false);

    const star = interpretRobots(ROBOTS, result(200, 'User-agent: *\nDisallow: /private\n'));
    expect(isAllowedBy(star, 'https://en.wikipedia.org/wiki/A')).toBe(true);
    expect(isAllowedBy(star, 'https://en.wikipedia.org/private/x')).toBe(false);

    const otherBot = interpretRobots(ROBOTS, result(200, 'User-agent: SomeBot\nDisallow: /\n'));
    expect(isAllowedBy(otherBot, 'https://en.wikipedia.org/wiki/A')).toBe(true);
  });

  it('reads the product token case-insensitively, as RFC 9309 says', () => {
    const rules = interpretRobots(ROBOTS, result(200, 'User-agent: gopherhole\nDisallow: /\n'));
    expect(isAllowedBy(rules, 'https://en.wikipedia.org/wiki/A')).toBe(false);
  });

  it('allows everything on a 4xx and nothing on 429, 5xx or other statuses', () => {
    for (const status of [400, 401, 403, 404, 410]) expect(isAllowedBy(interpretRobots(ROBOTS, result(status)), 'https://en.wikipedia.org/x')).toBe(true);
    for (const status of [429, 500, 502, 503, 304, 302, 100]) expect(isAllowedBy(interpretRobots(ROBOTS, result(status)), 'https://en.wikipedia.org/x')).toBe(false);
  });

  it('refuses a URL the file does not cover rather than guessing', () => {
    const rules = interpretRobots(ROBOTS, result(200, ''));
    expect(isAllowedBy(rules, 'https://docs.python.org/x')).toBe(false);
  });
});

describe('robots.txt in the gateway', () => {
  it('refuses a page robots.txt disallows for Gopherhole, without fetching it', async () => {
    const { net, gateway } = setup();
    net.route(ROBOTS, robotsTxt('User-agent: Gopherhole\nDisallow: /wiki/\n'));
    net.route(PAGE_URL, html('Gopher'));
    expectFailure(await gateway.resolve(PAGE), /robots\.txt of en\.wikipedia\.org disallows this page/);
    expect(pageUrls(net)).toEqual([]);
  });

  it('allows a page when robots.txt is missing (404)', async () => {
    const { net, gateway } = setup();
    net.route(ROBOTS, { status: 404 });
    net.route(PAGE_URL, html('Gopher'));
    expect((await gateway.resolve(PAGE)).kind).toBe('menu');
    expect(pageUrls(net)).toEqual([PAGE_URL]);
  });

  it('stays out when robots.txt cannot be read, for every kind of failure', async () => {
    const failures: [string, (s: ReturnType<typeof setup>) => void][] = [
      ['500', (s) => s.net.route(ROBOTS, { status: 500 })],
      ['503', (s) => s.net.route(ROBOTS, { status: 503 })],
      ['429', (s) => s.net.route(ROBOTS, { status: 429 })],
      ['refused', (s) => s.net.route(ROBOTS, { refuse: true })],
      ['off-allowlist redirect', (s) => s.net.route(ROBOTS, { status: 301, headers: { location: 'https://cdn.example/robots.txt' } })],
      ['redirect loop', (s) => s.net.route(ROBOTS, { status: 302, headers: { location: '/robots.txt' } })],
    ];
    for (const [name, arrange] of failures) {
      const s = setup();
      arrange(s);
      s.net.route(PAGE_URL, html('Gopher'));
      expectFailure(await s.gateway.resolve(PAGE), /Cannot read robots\.txt of en\.wikipedia\.org/);
      expect(pageUrls(s.net), name).toEqual([]);
    }
  });

  it('stays out when robots.txt times out', async () => {
    const { net, clock, gateway } = setup();
    net.route(ROBOTS, { hang: true });
    net.route(PAGE_URL, html('Gopher'));
    const pending = gateway.resolve(PAGE);
    await settle();
    clock.advance(10_000);
    // The page's own deadline and robots.txt's run together; either reason is honest.
    expectFailure(await pending, /robots\.txt|did not answer/);
    expect(pageUrls(net)).toEqual([]);
  });

  it('caches robots.txt per host, shares one fetch, and fetches it again after an hour', async () => {
    const { net, clock, gateway } = setup();
    let fetches = 0;
    net.route(ROBOTS, () => {
      fetches++;
      return robotsTxt('User-agent: *\nAllow: /\n');
    });
    for (const p of ['a', 'b', 'c']) net.route(`https://en.wikipedia.org/${p}`, html(p));
    await Promise.all(['a', 'b'].map((p) => gateway.resolve(`en.wikipedia.org/${p}`)));
    expect(fetches).toBe(1);
    await gateway.resolve('en.wikipedia.org/c');
    expect(fetches).toBe(1);
    clock.advance(60 * 60 * 1000 + 1);
    await gateway.resolve('en.wikipedia.org/d');
    expect(fetches).toBe(2);
  });

  it('retries an unreachable robots.txt after two minutes', async () => {
    const { net, clock, gateway } = setup();
    let status = 503;
    net.route(ROBOTS, () => ({ status }));
    net.route(PAGE_URL, html('Gopher'));
    expectFailure(await gateway.resolve(PAGE), /Cannot read robots\.txt/);
    status = 404;
    clock.advance(60_000);
    expectFailure(await gateway.resolve('en.wikipedia.org/wiki/Other'), /Cannot read robots\.txt/);
    clock.advance(60_001);
    // The failed page itself is cached for 30 s, so ask for a fresh one.
    expect((await gateway.resolve(PAGE)).kind).toBe('menu');
    expect(pageUrls(net)).toEqual([PAGE_URL]);
  });

  it('checks robots.txt again for each redirect hop', async () => {
    const { net, gateway } = setup();
    net.route(ROBOTS, robotsTxt('User-agent: *\nDisallow: /secret\n'));
    net.route(PAGE_URL, { status: 302, headers: { location: '/secret/page' } });
    net.route('https://en.wikipedia.org/secret/page', html('Secret'));
    expectFailure(await gateway.resolve(PAGE), /disallows/);
    expect(pageUrls(net)).toEqual([PAGE_URL]);
  });

  it('checks the robots.txt of the host a redirect lands on', async () => {
    const { net, gateway } = setup();
    net.route(PAGE_URL, { status: 302, headers: { location: 'https://docs.python.org/3/' } });
    net.route('https://docs.python.org/robots.txt', robotsTxt('User-agent: *\nDisallow: /\n'));
    net.route('https://docs.python.org/3/', html('Python'));
    expectFailure(await gateway.resolve(PAGE), /robots\.txt of docs\.python\.org/);
    expect(pageUrls(net)).toEqual([PAGE_URL]);
  });

  it('reads robots.txt larger than 512 KB up to its first 512 KB', async () => {
    const { net, gateway } = setup();
    const head = 'User-agent: *\nDisallow: /wiki/\n';
    net.route(ROBOTS, { status: 200, headers: {}, body: [head, '#'.repeat(700 * 1024)] });
    net.route(PAGE_URL, html('Gopher'));
    expectFailure(await gateway.resolve(PAGE), /disallows/);
  });

  it('applies to search result pages too', async () => {
    const { net, gateway } = setup();
    net.route(ROBOTS, robotsTxt('User-agent: *\nDisallow: /w/index.php?search=\n'));
    net.route('https://en.wikipedia.org/w/index.php?search=gopher', html('Results'));
    expectFailure(await gateway.resolve('en.wikipedia.org/w/index.php#?search', { search: 'gopher' }), /disallows/);
  });
});
