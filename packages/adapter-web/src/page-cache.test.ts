import { describe, expect, it } from 'vitest';
import { GatewayError } from './errors';
import { createPageCache } from './page-cache';
import { fakeClock, html, settle } from './testing/fakes';
import { expectFailure, pageUrls, setup } from './testing/harness';

function cache(overrides: Partial<Parameters<typeof createPageCache<string>>[0]> = {}) {
  const clock = fakeClock();
  const c = createPageCache<string>({
    now: clock.now,
    ttlMs: 1000,
    failureTtlMs: 100,
    maxEntries: 3,
    maxWeight: 1000,
    weigh: (v) => v.length,
    ...overrides,
  });
  return { clock, c };
}

describe('page cache', () => {
  it('keeps a value for its time to live', async () => {
    const { clock, c } = cache();
    let loads = 0;
    const load = async () => `v${++loads}`;
    expect(await c.get('k', load)).toEqual({ ok: true, value: 'v1' });
    clock.advance(999);
    expect(await c.get('k', load)).toEqual({ ok: true, value: 'v1' });
    clock.advance(1);
    expect(await c.get('k', load)).toEqual({ ok: true, value: 'v2' });
  });

  it('shares one load between concurrent callers', async () => {
    const { c } = cache();
    let loads = 0;
    let finish: (v: string) => void = () => {};
    const load = () => {
      loads++;
      return new Promise<string>((r) => {
        finish = r;
      });
    };
    const a = c.get('k', load);
    const b = c.get('k', load);
    await settle(); // the load starts on a later tick
    finish('shared');
    expect(await a).toEqual({ ok: true, value: 'shared' });
    expect(await b).toEqual({ ok: true, value: 'shared' });
    expect(loads).toBe(1);
  });

  it('keeps failures briefly, and not at all when they are not cacheable', async () => {
    const { clock, c } = cache();
    let loads = 0;
    const fail = async (): Promise<string> => {
      loads++;
      throw new GatewayError('status', 'broken');
    };
    expect(await c.get('k', fail)).toMatchObject({ ok: false, error: { message: 'broken' } });
    expect(await c.get('k', fail)).toMatchObject({ ok: false });
    expect(loads).toBe(1);
    clock.advance(100);
    await c.get('k', fail);
    expect(loads).toBe(2);

    let busy = 0;
    const refuse = async (): Promise<string> => {
      busy++;
      throw new GatewayError('busy', 'busy', { cacheable: false });
    };
    await c.get('b', refuse);
    await c.get('b', refuse);
    expect(busy).toBe(2);
  });

  it('turns a thrown non-gateway error into a plain failure', async () => {
    const { c } = cache();
    const result = await c.get('k', () => {
      throw new TypeError('secret internal detail at foo.ts:12');
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toBe('The gateway could not load this page.');
  });

  it('is bounded by entry count, evicting the least recently used', async () => {
    const { c } = cache();
    const loads: string[] = [];
    const load = (k: string) => async () => {
      loads.push(k);
      return k;
    };
    for (const k of ['a', 'b', 'c']) await c.get(k, load(k));
    await c.get('a', load('a')); // a is now the most recent
    await c.get('d', load('d')); // evicts b
    expect(c.size).toBe(3);
    await c.get('a', load('a'));
    await c.get('b', load('b'));
    expect(loads).toEqual(['a', 'b', 'c', 'd', 'b']);
  });

  it('is bounded by total weight, and never keeps one value heavier than the bound', async () => {
    const { c } = cache({ maxEntries: 100, maxWeight: 10 });
    await c.get('a', async () => 'aaaa');
    await c.get('b', async () => 'bbbb');
    await c.get('c', async () => 'cccc'); // 12 > 10: a goes
    expect(c.size).toBe(2);
    expect(c.weight).toBe(8);
    await c.get('huge', async () => 'x'.repeat(11));
    expect(c.size).toBe(2);
  });

  it('keeps nothing when the time to live is zero', async () => {
    const { c } = cache({ ttlMs: 0, failureTtlMs: 0 });
    let loads = 0;
    await c.get('k', async () => `${++loads}`);
    await c.get('k', async () => `${++loads}`);
    expect(loads).toBe(2);
  });
});

describe('page cache in the gateway', () => {
  it('serves a page again from memory, and fetches it again after 10 minutes', async () => {
    const { net, clock, gateway } = setup();
    net.route('https://en.wikipedia.org/wiki/A', html('A', '<h2 id="x">X</h2>'));
    await gateway.resolve('en.wikipedia.org/wiki/A');
    await gateway.resolve('en.wikipedia.org/wiki/A#s1');
    await gateway.inspect('en.wikipedia.org/wiki/A');
    expect(pageUrls(net)).toHaveLength(1);
    clock.advance(10 * 60 * 1000);
    await gateway.resolve('en.wikipedia.org/wiki/A');
    expect(pageUrls(net)).toHaveLength(2);
  });

  it('makes one upstream request for many concurrent requests of one page', async () => {
    const { net, gateway } = setup();
    net.route('https://en.wikipedia.org/wiki/A', html('A'));
    const results = await Promise.all(Array.from({ length: 10 }, () => gateway.resolve('en.wikipedia.org/wiki/A')));
    expect(results.every((r) => r.kind === 'menu' && r.menu.items[0]?.display === 'A')).toBe(true);
    expect(pageUrls(net)).toHaveLength(1);
  });

  it('remembers a failure for 30 seconds so a broken URL cannot hammer the site', async () => {
    const { net, clock, gateway } = setup();
    net.route('https://en.wikipedia.org/broken', { status: 500 });
    for (let i = 0; i < 5; i++) expectFailure(await gateway.resolve('en.wikipedia.org/broken'), /HTTP 500/);
    expect(pageUrls(net)).toHaveLength(1);
    clock.advance(30_000);
    expectFailure(await gateway.resolve('en.wikipedia.org/broken'), /HTTP 500/);
    expect(pageUrls(net)).toHaveLength(2);
  });

  it('remembers a timeout too', async () => {
    const { net, clock, gateway } = setup();
    net.route('https://en.wikipedia.org/slow', { hang: true });
    const first = gateway.resolve('en.wikipedia.org/slow');
    await settle();
    clock.advance(10_000);
    expectFailure(await first, /did not answer/);
    expectFailure(await gateway.resolve('en.wikipedia.org/slow'), /did not answer/);
    expect(pageUrls(net)).toHaveLength(1);
  });

  it('honours the configured time to live', async () => {
    const { net, clock, gateway } = setup({ config: { cacheTtlMs: 1000 } });
    net.route('https://en.wikipedia.org/wiki/A', html('A'));
    await gateway.resolve('en.wikipedia.org/wiki/A');
    clock.advance(1000);
    await gateway.resolve('en.wikipedia.org/wiki/A');
    expect(pageUrls(net)).toHaveLength(2);
  });

  it('is bounded: an evicted page is fetched again', async () => {
    const { net, gateway } = setup({ tuning: { cacheMaxEntries: 2 } });
    for (const p of ['a', 'b', 'c']) net.route(`https://en.wikipedia.org/${p}`, html(p));
    for (const p of ['a', 'b', 'c', 'a']) await gateway.resolve(`en.wikipedia.org/${p}`);
    expect(pageUrls(net)).toEqual(['a', 'b', 'c', 'a'].map((p) => `https://en.wikipedia.org/${p}`));
  });
});
