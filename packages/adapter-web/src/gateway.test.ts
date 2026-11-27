import { MIN_BUDGET_TOKENS } from '@gopherhole/core';
import { describe, expect, it } from 'vitest';
import { createGateway } from './gateway';
import type { LocalSite } from './types';
import { fakeCore, html, selectable, TEST_CONFIG } from './testing/fakes';
import { expectFailure, pageUrls, setup } from './testing/harness';

const demo: LocalSite = {
  title: 'Daily Bugle (synthetic demo)',
  fetch(pathAndQuery) {
    if (pathAndQuery === '/') {
      return {
        status: 200,
        html: '<title>Daily Bugle</title><a href="/news/1">Story</a><a href="https://example.com/ad">Ad</a><form action="/search"><input name="q">',
      };
    }
    if (pathAndQuery === '/news/1') return { status: 200, html: '<title>Story</title><h2 id="body">Body</h2>' };
    if (pathAndQuery.startsWith('/search?')) return { status: 200, html: `<title>Results for ${pathAndQuery}</title>` };
    if (pathAndQuery === '/throws') throw new Error('demo exploded at line 3');
    if (pathAndQuery === '/teapot') return { status: 418, html: '' };
    return { status: 404, html: 'not found' };
  },
};

const withDemo = () => setup({ config: { localSites: { demo } } });

describe('root menu and about', () => {
  it('lists the configured sites, the local sites and the about document', async () => {
    const { net, gateway } = withDemo();
    for (const s of ['', '/']) {
      const res = await gateway.resolve(s);
      expect(res).toMatchObject({ kind: 'menu', selector: '' });
      if (res.kind !== 'menu') return;
      expect(selectable(res.menu).map((i) => [i.type, i.display, i.selector])).toEqual([
        ['1', 'Wikipedia', 'en.wikipedia.org/wiki/Main_Page'],
        ['1', 'docs.python.org', 'docs.python.org'],
        ['1', 'www.rfc-editor.org', 'www.rfc-editor.org'],
        ['1', 'Daily Bugle (synthetic demo)', 'demo'],
        ['0', 'About this gateway', 'about'],
      ]);
      for (const item of selectable(res.menu)) expect([item.host, item.port]).toEqual(['gopher.test', 70]);
    }
    expect(net.requests).toHaveLength(0);
  });

  it('serves the about document, honest about prompt injection', async () => {
    const { gateway } = withDemo();
    const res = await gateway.resolve('about');
    expect(res.kind).toBe('text');
    if (res.kind !== 'text') return;
    const text = res.doc.lines.join(' ').replace(/\s+/g, ' ');
    expect(text).toMatch(/reduces the room for prompt injection/);
    expect(text).toMatch(/does not prevent prompt injection/);
    expect(text).not.toMatch(/\b(blocks|stops|prevents) (prompt )?injection/);
    expect(text).toMatch(/does not run JavaScript/);
    expect(text).toMatch(/GET requests only/);
    expect(text).toMatch(/2 MB/);
    expect(text).toMatch(/10 seconds/);
    expect(text).toMatch(/in memory for up to 10 minutes/);
    expect(text).toMatch(/en\.wikipedia\.org/);
    expect(text).toMatch(/synthetic/);
    for (const line of res.doc.lines) expect(line.length).toBeLessThanOrEqual(70);
  });

  it('cuts the root menu and the about document to a budget, with continuations that work', async () => {
    const { gateway } = withDemo();
    const about = await gateway.resolve('about', { maxTokens: MIN_BUDGET_TOKENS });
    expect(about.next).toBe('about@4');
    const rest = await gateway.resolve(about.next ?? '', { maxTokens: MIN_BUDGET_TOKENS });
    expect(rest).toMatchObject({ kind: 'text', selector: 'about@4', next: 'about@8' });

    const root = await gateway.resolve('', { maxTokens: MIN_BUDGET_TOKENS });
    expect(root.next).toBe('@4');
    const more = await gateway.resolve('@4');
    expect(more).toMatchObject({ kind: 'menu', selector: '@4' });
    if (more.kind === 'menu') expect(selectable(more.menu).map((i) => i.selector)).toContain('about');
  });
});

describe('pages', () => {
  it('renders a page as its root menu, minting selectors for served links only', async () => {
    const { net, gateway } = setup();
    net.route(
      'https://en.wikipedia.org/wiki/Gopher_(protocol)',
      html(
        'Gopher (protocol)',
        '<a href="/wiki/RFC_1436">RFC 1436</a><a href="https://docs.python.org/3/">Python</a>' +
          '<a href="https://example.com/x">Elsewhere</a><a href="#History">History</a><h2 id="History">History</h2>',
      ),
    );
    const res = await gateway.resolve('en.wikipedia.org/wiki/Gopher_(protocol)');
    expect(res).toMatchObject({
      kind: 'menu',
      selector: 'en.wikipedia.org/wiki/Gopher_(protocol)',
      sourceUrl: 'https://en.wikipedia.org/wiki/Gopher_(protocol)',
    });
    if (res.kind !== 'menu') return;
    expect(selectable(res.menu).map((i) => [i.type, i.selector])).toEqual([
      ['1', 'en.wikipedia.org/wiki/RFC_1436'],
      ['1', 'docs.python.org/3/'],
      ['h', 'URL:https://example.com/x'],
      ['1', 'en.wikipedia.org/wiki/Gopher_(protocol)#:History'],
      ['0', 'en.wikipedia.org/wiki/Gopher_(protocol)#s1'],
    ]);
  });

  it('opens a node, and an anchor, and falls back to the root menu for an unknown anchor', async () => {
    const { net, gateway } = setup();
    net.route('https://en.wikipedia.org/wiki/A', html('A', '<h2 id="History">History</h2><h2 id="Café">Cafe</h2>'));
    expect(await gateway.resolve('en.wikipedia.org/wiki/A#s1')).toMatchObject({ kind: 'text', doc: { lines: ['History'] } });
    expect(await gateway.resolve('en.wikipedia.org/wiki/A#:History')).toMatchObject({
      kind: 'text',
      selector: 'en.wikipedia.org/wiki/A#s1',
    });
    expect(await gateway.resolve('en.wikipedia.org/wiki/A#History')).toMatchObject({ kind: 'text', selector: 'en.wikipedia.org/wiki/A#s1' });
    expect(await gateway.resolve('en.wikipedia.org/wiki/A#:Caf%C3%A9')).toMatchObject({ kind: 'text', doc: { lines: ['Cafe'] } });
    expect(await gateway.resolve('en.wikipedia.org/wiki/A#:Café')).toMatchObject({ kind: 'text', doc: { lines: ['Cafe'] } });
    expect(await gateway.resolve('en.wikipedia.org/wiki/A#:Nowhere')).toMatchObject({ kind: 'menu', selector: 'en.wikipedia.org/wiki/A' });
    expect(await gateway.resolve('en.wikipedia.org/wiki/A#:constructor')).toMatchObject({ kind: 'menu' });
    expectFailure(await gateway.resolve('en.wikipedia.org/wiki/A#s9'), /not on the page/);
    expectFailure(await gateway.resolve('en.wikipedia.org/wiki/A#constructor'), /not on the page/);
    expect(pageUrls(net)).toHaveLength(1);
  });

  it('passes the budget and the offset through, and returns next as a selector that continues', async () => {
    const { net, gateway } = setup();
    const links = Array.from({ length: 10 }, (_, i) => `<a href="/wiki/P${i}">P${i}</a>`).join('');
    net.route('https://en.wikipedia.org/wiki/List', html('List', links));
    const first = await gateway.resolve('en.wikipedia.org/wiki/List', { maxTokens: MIN_BUDGET_TOKENS });
    expect(first.next).toBe('en.wikipedia.org/wiki/List#root@4');
    if (first.kind !== 'menu') throw new Error('menu expected');
    expect(first.menu.items.at(-1)).toMatchObject({ type: '1', selector: 'en.wikipedia.org/wiki/List#root@4' });
    const second = await gateway.resolve(first.next ?? '', { maxTokens: MIN_BUDGET_TOKENS });
    expect(second).toMatchObject({ selector: 'en.wikipedia.org/wiki/List#root@4', next: 'en.wikipedia.org/wiki/List#root@8' });
    const last = await gateway.resolve('en.wikipedia.org/wiki/List#root@8', { maxTokens: MIN_BUDGET_TOKENS });
    expect(last.next).toBeUndefined();
    if (last.kind === 'menu') expect(last.menu.items.map((i) => i.display)).toEqual(['P7', 'P8', 'P9']);
    const past = await gateway.resolve('en.wikipedia.org/wiki/List#root@999');
    expect(past).toMatchObject({ kind: 'menu', menu: { items: [] } });
  });

  it('refuses a budget below the minimum, or one that is not a number', async () => {
    const { net, gateway } = setup();
    net.route('https://en.wikipedia.org/wiki/A', html('A'));
    const reason = new RegExp(`max_tokens must be at least ${MIN_BUDGET_TOKENS}`);
    for (const maxTokens of [0, 64, MIN_BUDGET_TOKENS - 1, -1, Number.NaN, Number.POSITIVE_INFINITY, String(MIN_BUDGET_TOKENS) as unknown as number]) {
      expectFailure(await gateway.resolve('en.wikipedia.org/wiki/A', { maxTokens }), reason);
    }
    expect((await gateway.resolve('en.wikipedia.org/wiki/A', { maxTokens: MIN_BUDGET_TOKENS + 0.7 })).kind).toBe('menu');
  });

  it('gives a long target a short id that resolves and stays stable', async () => {
    const { net, gateway } = setup();
    const longPath = `/wiki/${'Very_long_title_'.repeat(20)}`;
    net.route('https://en.wikipedia.org/wiki/Index', html('Index', `<a href="${longPath}">Long</a>`));
    net.route(`https://en.wikipedia.org${longPath}`, html('Long page', '<h2 id="a">A</h2>'));
    const index = await gateway.resolve('en.wikipedia.org/wiki/Index');
    if (index.kind !== 'menu') throw new Error('menu expected');
    const link = selectable(index.menu)[0];
    expect(link?.selector).toMatch(/^~[0-9a-f]{16}$/);
    const again = await gateway.resolve('en.wikipedia.org/wiki/Index');
    expect(again.kind === 'menu' && selectable(again.menu)[0]?.selector).toBe(link?.selector);
    const long = await gateway.resolve(link?.selector ?? '');
    expect(long).toMatchObject({ kind: 'menu', selector: link?.selector, sourceUrl: `https://en.wikipedia.org${longPath}` });
    if (long.kind !== 'menu') return;
    const node = selectable(long.menu).find((i) => i.type === '0');
    expect(node?.selector).toMatch(/^~[0-9a-f]{16}$/);
    expect(await gateway.resolve(node?.selector ?? '')).toMatchObject({ kind: 'text', doc: { lines: ['A'] } });
  });

  it('tells the user to go back when a short id is unknown', async () => {
    const { gateway } = setup();
    expectFailure(await gateway.resolve('~0123456789abcdef'), /expired\. Go back/);
    expectFailure(await gateway.resolve('~'), /does not know that selector/);
  });

  it('keeps the requested page as the base of node selectors after a redirect', async () => {
    const { net, gateway } = setup();
    net.route('https://en.wikipedia.org/wiki/Gopher', { status: 301, headers: { location: '/wiki/Gopher_(protocol)' } });
    net.route('https://en.wikipedia.org/wiki/Gopher_(protocol)', html('Gopher', '<h2 id="h">H</h2><a href="Other">Other</a>'));
    const res = await gateway.resolve('en.wikipedia.org/wiki/Gopher');
    expect(res).toMatchObject({ selector: 'en.wikipedia.org/wiki/Gopher', sourceUrl: 'https://en.wikipedia.org/wiki/Gopher_(protocol)' });
    if (res.kind !== 'menu') return;
    expect(selectable(res.menu).map((i) => i.selector)).toEqual(['en.wikipedia.org/wiki/Gopher#s1', 'en.wikipedia.org/wiki/Other']);
  });
});

describe('search', () => {
  it('turns a single-field form into a type 7 item whose search returns the result page', async () => {
    const { net, gateway } = setup();
    net.route(
      'https://en.wikipedia.org/wiki/Main_Page',
      html('Main', '<form action="/w/index.php?title=Special%3ASearch"><input name="search"><form action="https://example.com/s"><input name="q">'),
    );
    net.route('https://en.wikipedia.org/w/index.php?title=Special%3ASearch&search=gopher+protocol', html('Search results', '<a href="/wiki/Gopher">Gopher</a>'));
    const main = await gateway.resolve('en.wikipedia.org/wiki/Main_Page');
    if (main.kind !== 'menu') throw new Error('menu expected');
    const searches = main.menu.items.filter((i) => i.type === '7');
    expect(searches.map((i) => i.selector)).toEqual(['en.wikipedia.org/w/index.php?title=Special%3ASearch#?search']);

    const results = await gateway.resolve(searches[0]?.selector ?? '', { search: '  gopher protocol ' });
    expect(results).toMatchObject({
      kind: 'menu',
      selector: 'en.wikipedia.org/w/index.php?title=Special%3ASearch&search=gopher+protocol',
      sourceUrl: 'https://en.wikipedia.org/w/index.php?title=Special%3ASearch&search=gopher+protocol',
    });
    if (results.kind === 'menu') expect(results.menu.items[0]?.display).toBe('Search results');
  });

  it('answers a search selector without a search string with a prompt, not an error', async () => {
    const { net, gateway } = setup();
    const res = await gateway.resolve('en.wikipedia.org/w/index.php#?search');
    expect(res).toMatchObject({
      kind: 'menu',
      menu: { items: [{ type: '7', selector: 'en.wikipedia.org/w/index.php#?search', host: 'gopher.test', port: 70 }] },
    });
    expect(net.requests).toHaveLength(0);
  });

  it('bounds the search string, and strips control characters from it', async () => {
    const { net, gateway } = setup();
    expectFailure(await gateway.resolve('en.wikipedia.org/w#?q', { search: 'x'.repeat(257) }), /too long \(at most 256 characters\)/);
    expect(net.requests).toHaveLength(0);
    net.route('https://en.wikipedia.org/w?q=ab', html('ok'));
    expect(await gateway.resolve('en.wikipedia.org/w#?q', { search: 'a\u0000\u001bb' })).toMatchObject({ selector: 'en.wikipedia.org/w?q=ab' });
  });

  it('works on a local site, with no network at all', async () => {
    const { net, gateway } = withDemo();
    const home = await gateway.resolve('demo');
    if (home.kind !== 'menu') throw new Error('menu expected');
    const search = home.menu.items.find((i) => i.type === '7');
    expect(search?.selector).toBe('demo/search#?q');
    const res = await gateway.resolve(search?.selector ?? '', { search: 'mayor' });
    expect(res).toMatchObject({ kind: 'menu', selector: 'demo/search?q=mayor' });
    expect(net.requests).toHaveLength(0);
    expect(net.lookups).toHaveLength(0);
  });
});

describe('local sites', () => {
  it('serves pages from memory under the pseudo-hostname', async () => {
    const { net, gateway } = withDemo();
    const res = await gateway.resolve('demo');
    expect(res).toMatchObject({ kind: 'menu', selector: 'demo', sourceUrl: 'https://demo/' });
    if (res.kind !== 'menu') return;
    expect(selectable(res.menu).map((i) => [i.type, i.selector])).toEqual([
      ['1', 'demo/news/1'],
      ['h', 'URL:https://example.com/ad'],
      ['7', 'demo/search#?q'],
    ]);
    expect(await gateway.resolve('demo/news/1#:body')).toMatchObject({ kind: 'text', selector: 'demo/news/1#s1' });
    expect(net.requests).toHaveLength(0);
  });

  it('reports a missing page, an odd status and a throwing site as type 3 items', async () => {
    const { gateway } = withDemo();
    expectFailure(await gateway.resolve('demo/nowhere'), /not on this site \(404\)/);
    expectFailure(await gateway.resolve('demo/teapot'), /HTTP status 418/);
    const display = expectFailure(await gateway.resolve('demo/throws'), /failed to answer/);
    expect(display).not.toMatch(/exploded|line 3/);
  });

  it('is not reachable by a redirect from a remote site', async () => {
    const { net, gateway } = withDemo();
    net.route('https://en.wikipedia.org/x', { status: 302, headers: { location: 'https://demo/' } });
    expectFailure(await gateway.resolve('en.wikipedia.org/x'), /redirects to demo, which is not served/);
  });
});

describe('inspect', () => {
  it('reports the stats and the size of the root menu as served', async () => {
    const { net, gateway } = setup();
    const page = html('Bloated', '<a href="/a">A</a><h2 id="x">X</h2>');
    net.route('https://en.wikipedia.org/wiki/B', page);
    const info = await gateway.inspect('en.wikipedia.org/wiki/B#s1');
    const wire = fakeCore.serializeMenu(
      (await gateway.resolve('en.wikipedia.org/wiki/B')).kind === 'menu'
        ? ((await gateway.resolve('en.wikipedia.org/wiki/B')) as { menu: Parameters<typeof fakeCore.serializeMenu>[0] }).menu
        : { items: [] },
    );
    expect(info).toEqual({
      selector: 'en.wikipedia.org/wiki/B',
      url: 'https://en.wikipedia.org/wiki/B',
      title: 'Bloated',
      stats: expect.objectContaining({ rawBytes: Buffer.byteLength(page.body as string) }),
      menuBytes: Buffer.byteLength(wire),
      menuTokens: Math.ceil(Buffer.byteLength(wire) / 4),
    });
    expect(pageUrls(net)).toHaveLength(1);
  });

  it('returns null for what is not a page, or a page that cannot be fetched', async () => {
    const { net, gateway } = setup();
    net.route('https://en.wikipedia.org/broken', { status: 500 });
    for (const s of ['', 'about', 'URL:https://x.org/', 'example.com/', '~0123456789abcdef', 'en.wikipedia.org/broken']) {
      expect(await gateway.inspect(s), s).toBeNull();
    }
  });
});

describe('toSelector', () => {
  it('normalizes URLs of served sites and selectors, and refuses the rest', () => {
    const { gateway } = withDemo();
    expect(gateway.toSelector('https://en.wikipedia.org/wiki/Gopher_(protocol)')).toBe('en.wikipedia.org/wiki/Gopher_(protocol)');
    expect(gateway.toSelector('http://en.wikipedia.org/wiki/Gopher_(protocol)#History')).toBe('en.wikipedia.org/wiki/Gopher_(protocol)#:History');
    expect(gateway.toSelector('  HTTPS://EN.WIKIPEDIA.ORG/  ')).toBe('en.wikipedia.org');
    expect(gateway.toSelector('/en.wikipedia.org/wiki/A')).toBe('en.wikipedia.org/wiki/A');
    expect(gateway.toSelector('EN.wikipedia.org?x=1')).toBe('en.wikipedia.org/?x=1');
    expect(gateway.toSelector('')).toBe('');
    expect(gateway.toSelector('/')).toBe('');
    expect(gateway.toSelector('/about')).toBe('about');
    expect(gateway.toSelector('demo')).toBe('demo');
    expect(gateway.toSelector('https://example.com/')).toBeNull();
    expect(gateway.toSelector('https://en.wikipedia.org:8443/')).toBeNull();
    expect(gateway.toSelector('ftp://en.wikipedia.org/')).toBeNull();
    expect(gateway.toSelector('example.com/x')).toBeNull();
    expect(gateway.toSelector('URL:https://en.wikipedia.org/')).toBeNull();
    expect(gateway.toSelector('~0123456789abcdef')).toBeNull();
    expect(gateway.toSelector(42 as unknown as string)).toBeNull();
  });

  it('gives a long URL a short id that resolves', async () => {
    const { net, gateway } = setup();
    const url = `https://en.wikipedia.org/wiki/${'x'.repeat(300)}`;
    net.route(url, html('Long'));
    const selector = gateway.toSelector(url);
    expect(selector).toMatch(/^~[0-9a-f]{16}$/);
    expect(gateway.toSelector(selector ?? '')).toBe(selector);
    expect(await gateway.resolve(selector ?? '')).toMatchObject({ kind: 'menu', sourceUrl: url });
  });
});

describe('failure handling', () => {
  it('turns every kind of bad request into a type 3 item', async () => {
    const { gateway } = setup();
    const cases: [string, RegExp][] = [
      ['example.com/', /does not serve example\.com/],
      ['URL:javascript:alert(1)', /not a web address/],
      ['URL:', /not a web address/],
      ['en.wikipedia.org/a\tb', /does not know that selector/],
      ['en.wikipedia.org/#?', /does not know that selector/],
      [`en.wikipedia.org/${'a'.repeat(9000)}`, /too long/],
      ['~zzzz', /expired/],
      ['about@99999999999', /does not know that selector/],
    ];
    for (const [selector, reason] of cases) {
      const res = await gateway.resolve(selector);
      expectFailure(res, reason);
      expect(res.selector).not.toMatch(/[\t\r\n\0]/);
      expect(Buffer.byteLength(res.selector)).toBeLessThanOrEqual(255);
    }
  });

  it('survives a renderer and a compiler that throw, and a compiler that returns junk', async () => {
    const throwingRender = setup();
    const g1 = createGateway(TEST_CONFIG, {
      lookup: throwingRender.net.lookup,
      transport: throwingRender.net.transport,
      core: {
        ...fakeCore,
        renderNode: () => {
          throw new Error('boom: internal stack');
        },
      },
    });
    const display = expectFailure(await g1.resolve(''), /could not render/);
    expect(display).not.toMatch(/boom/);

    const { net } = setup();
    net.route('https://en.wikipedia.org/a', html('A'));
    for (const compileHtml of [
      () => {
        throw new Error('parse5 exploded');
      },
      () => null as unknown as ReturnType<typeof fakeCore.compileHtml>,
      () => ({ ...fakeCore.compileHtml('', { baseUrl: 'https://x/' }), rootId: 'missing' }),
    ]) {
      const g = createGateway(TEST_CONFIG, { lookup: net.lookup, transport: net.transport, core: { ...fakeCore, compileHtml } });
      expectFailure(await g.resolve('en.wikipedia.org/a'), /could not read this page/);
    }
  });

  it('falls back to its own error item when core cannot build one', async () => {
    const { net } = setup();
    const g = createGateway(TEST_CONFIG, {
      lookup: net.lookup,
      transport: net.transport,
      core: {
        ...fakeCore,
        errorMenu: () => {
          throw new Error('not implemented');
        },
      },
    });
    const res = await g.resolve('example.com/');
    expect(res).toEqual({
      kind: 'menu',
      selector: 'example.com/',
      menu: { items: [{ type: '3', display: 'The gateway does not serve example.com.', selector: '', host: 'gopher.test', port: 70 }] },
    });
  });

  it('never rejects for odd arguments', async () => {
    const { gateway } = setup();
    for (const [selector, options] of [
      [undefined, undefined],
      [null, null],
      [{}, {}],
      ['', { search: 42 }],
      ['en.wikipedia.org/w#?q', { search: {} }],
    ] as const) {
      const res = await gateway.resolve(selector as unknown as string, options as unknown as undefined);
      expect(['menu', 'text']).toContain(res.kind);
    }
  });
});

describe('title and pageSelector', () => {
  it('names the page and the node for every response that is part of a page', async () => {
    const { net, gateway } = setup();
    const links = Array.from({ length: 6 }, (_, i) => `<a href="/wiki/P${i}">P${i}</a>`).join('');
    net.route('https://en.wikipedia.org/wiki/A', html('Page A', `<h2 id="History">History of A</h2>${links}<form action="/w"><input name="q">`));
    net.route('https://en.wikipedia.org/w?q=x', html('Results for x'));
    const page = 'en.wikipedia.org/wiki/A';
    expect(await gateway.resolve(page)).toMatchObject({ title: 'Page A', pageSelector: page });
    expect(await gateway.resolve(`${page}#s1`)).toMatchObject({ title: 'History of A', pageSelector: page });
    expect(await gateway.resolve(`${page}#:History`)).toMatchObject({ title: 'History of A', pageSelector: page });
    const cut = await gateway.resolve(page, { maxTokens: MIN_BUDGET_TOKENS });
    expect(cut.next).toBeDefined();
    expect(await gateway.resolve(cut.next ?? '', { maxTokens: MIN_BUDGET_TOKENS })).toMatchObject({ title: 'Page A', pageSelector: page });
    expect(await gateway.resolve('en.wikipedia.org/w#?q', { search: 'x' })).toMatchObject({
      title: 'Results for x',
      pageSelector: 'en.wikipedia.org/w?q=x',
    });
  });

  it('leaves them out for the gateway\'s own pages, failures and external links', async () => {
    const { gateway } = setup();
    for (const s of ['', 'about', '@2', 'example.com/', 'URL:https://example.com/', 'en.wikipedia.org/w#?q']) {
      const res = await gateway.resolve(s);
      expect(res.title, s).toBeUndefined();
      expect(res.pageSelector, s).toBeUndefined();
    }
  });

  it('uses the short id as the page selector of a page whose selector is too long', async () => {
    const { net, gateway } = setup();
    const url = `https://en.wikipedia.org/wiki/${'x'.repeat(300)}`;
    net.route(url, html('Long', '<h2 id="a">A</h2>'));
    const root = await gateway.resolve(gateway.toSelector(url) ?? '');
    expect(root.pageSelector).toMatch(/^~[0-9a-f]{16}$/);
    expect(root.pageSelector).toBe(root.selector);
    if (root.kind !== 'menu') return;
    const node = await gateway.resolve(selectable(root.menu).find((i) => i.type === '0')?.selector ?? '');
    expect(node.pageSelector).toBe(root.pageSelector);
  });
});

describe('external links', () => {
  it('answers a URL: selector with a note naming the link, and fetches nothing', async () => {
    const { net, gateway } = setup();
    const res = await gateway.resolve('URL:https://example.com/a b?c=1');
    expect(res).toEqual({
      kind: 'text',
      selector: 'URL:https://example.com/a b?c=1',
      doc: { lines: ['This link leaves the gateway, which does not fetch it.', 'Open it in a web browser:', '', 'https://example.com/a%20b?c=1'] },
    });
    expect(net.requests).toHaveLength(0);
    expect(net.lookups).toHaveLength(0);
  });

  it('keeps the note within the smallest budget however long the URL is', async () => {
    const { gateway } = setup();
    const res = await gateway.resolve(`URL:https://example.com/${'é'.repeat(2000)}`, { maxTokens: MIN_BUDGET_TOKENS });
    expect(res.kind).toBe('text');
    if (res.kind !== 'text') return;
    expect(Array.from(res.doc.lines[3] ?? '').length).toBeLessThanOrEqual(200);
    expect(fakeCore.estimateTokens(fakeCore.serializeText(res.doc))).toBeLessThanOrEqual(MIN_BUDGET_TOKENS);
    expect(Buffer.byteLength(res.selector)).toBeLessThanOrEqual(255);
  });

  it('refuses a URL: selector that is not a web address', async () => {
    const { gateway } = setup();
    for (const s of ['URL:javascript:alert(1)', 'URL:file:///etc/passwd', 'URL:not a url', 'URL:']) {
      expectFailure(await gateway.resolve(s), /not a web address/);
    }
  });
});

describe('anchors named like Object.prototype members', () => {
  it('treats them as unknown unless the page defines them', async () => {
    const { net, gateway } = setup();
    net.route('https://en.wikipedia.org/wiki/A', html('A', '<h2 id="valueOf">Defined here</h2>'));
    for (const name of ['toString', '__proto__', 'hasOwnProperty', 'constructor', 'isPrototypeOf']) {
      expect(await gateway.resolve(`en.wikipedia.org/wiki/A#:${name}`), name).toMatchObject({ kind: 'menu', selector: 'en.wikipedia.org/wiki/A' });
    }
    expect(await gateway.resolve('en.wikipedia.org/wiki/A#:valueOf')).toMatchObject({ kind: 'text', title: 'Defined here' });
    expectFailure(await gateway.resolve('en.wikipedia.org/wiki/A#tostring'), /not on the page/);
    expectFailure(await gateway.resolve('en.wikipedia.org/wiki/A#constructor'), /not on the page/);
    // Not node syntax, so read as an anchor: unknown, so the root menu.
    expect(await gateway.resolve('en.wikipedia.org/wiki/A#__proto__')).toMatchObject({ kind: 'menu', selector: 'en.wikipedia.org/wiki/A' });
  });
});

describe('source', () => {
  it('returns the page exactly as fetched, sharing the cache entry with resolve', async () => {
    const { net, gateway } = setup();
    const body = '<title>Café</title><a href="/x">x</a>';
    net.route('https://en.wikipedia.org/wiki/A', { status: 301, headers: { location: '/wiki/B' } });
    net.route('https://en.wikipedia.org/wiki/B', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, body });
    await gateway.resolve('en.wikipedia.org/wiki/A');
    const bySelector = await gateway.source('en.wikipedia.org/wiki/A#s1');
    const byUrl = await gateway.source('https://en.wikipedia.org/wiki/A');
    expect(bySelector).toEqual({ ok: true, selector: 'en.wikipedia.org/wiki/A', url: 'https://en.wikipedia.org/wiki/B', html: body });
    expect(byUrl).toEqual(bySelector);
    expect(pageUrls(net)).toEqual(['https://en.wikipedia.org/wiki/A', 'https://en.wikipedia.org/wiki/B']);
  });

  it('decodes by the declared charset, like the compiler saw it', async () => {
    const { net, gateway } = setup();
    net.route('https://en.wikipedia.org/wiki/L', {
      status: 200,
      headers: { 'content-type': 'text/html; charset=iso-8859-1' },
      body: [new Uint8Array([0x3c, 0x70, 0x3e, 0xe9, 0x3c, 0x2f, 0x70, 0x3e])],
    });
    expect(await gateway.source('en.wikipedia.org/wiki/L')).toMatchObject({ ok: true, html: '<p>é</p>' });
  });

  it('follows the same rules as resolve, and never rejects', async () => {
    const { net, gateway } = setup();
    net.route('https://en.wikipedia.org/robots.txt', { status: 200, headers: {}, body: 'User-agent: *\nDisallow: /secret\n' });
    net.dns('docs.python.org', ['10.0.0.1']);
    net.route('https://en.wikipedia.org/gone', { status: 404 });
    net.route('https://en.wikipedia.org/img', { status: 200, headers: { 'content-type': 'image/png' }, body: 'x' });
    const cases: [unknown, RegExp][] = [
      ['en.wikipedia.org/secret', /disallows/],
      ['docs.python.org/3/', /private address/],
      ['en.wikipedia.org/gone', /HTTP 404/],
      ['en.wikipedia.org/img', /image\/png/],
      ['example.com/', /does not serve example\.com/],
      ['https://example.com/', /does not serve example\.com/],
      ['https://en.wikipedia.org:8443/', /does not serve/],
      ['ftp://en.wikipedia.org/', /only http and https/],
      ['', /not a web page/],
      ['about', /not a web page/],
      ['URL:https://example.com/', /not a web page/],
      ['~0123456789abcdef', /expired/],
      [42, /does not know that selector/],
    ];
    for (const [input, reason] of cases) {
      const res = await gateway.source(input as string);
      expect(res.ok, String(input)).toBe(false);
      if (!res.ok) {
        expect(res.error, String(input)).toMatch(reason);
        expect(Array.from(res.error).length).toBeLessThan(70);
      }
    }
    expect(pageUrls(net).filter((u) => u.includes('secret') || u.includes('python'))).toEqual([]);
  });

  it('returns a plain-text page as its text, and a local page as the site gave it', async () => {
    const { net, gateway } = withDemo();
    net.route('https://www.rfc-editor.org/x.txt', { status: 200, headers: { 'content-type': 'text/plain' }, body: 'line one\nline two\n' });
    expect(await gateway.source('www.rfc-editor.org/x.txt')).toMatchObject({ ok: true, html: 'line one\nline two\n' });
    expect(await gateway.source('demo/news/1')).toEqual({
      ok: true,
      selector: 'demo/news/1',
      url: 'https://demo/news/1',
      html: '<title>Story</title><h2 id="body">Body</h2>',
    });
  });

  it('counts the raw HTML in the cache bound', async () => {
    const { net, gateway } = setup({ tuning: { cacheMaxBytes: 1000 } });
    net.route('https://en.wikipedia.org/a', html('A', 'x'.repeat(300)));
    net.route('https://en.wikipedia.org/b', html('B', 'y'.repeat(300)));
    await gateway.source('en.wikipedia.org/a');
    await gateway.source('en.wikipedia.org/b'); // 2 x 2 x ~320 bytes > 1000: a is evicted
    await gateway.source('en.wikipedia.org/a');
    expect(pageUrls(net)).toEqual(['https://en.wikipedia.org/a', 'https://en.wikipedia.org/b', 'https://en.wikipedia.org/a']);
  });
});

describe('configuration', () => {
  it('fills in the defaults from tech.md', () => {
    const { gateway } = setup();
    expect(gateway.config).toMatchObject({
      cacheTtlMs: 600_000,
      maxBodyBytes: 2 * 1024 * 1024,
      timeoutMs: 10_000,
      maxRedirects: 3,
      gopherHost: 'gopher.test',
      gopherPort: 70,
    });
    expect(gateway.config.sites[1]).toEqual({ host: 'docs.python.org', startPath: '/', label: 'docs.python.org' });
  });

  it('refuses a configuration that would weaken the allowlist', () => {
    const make = (patch: Record<string, unknown>) => () => createGateway({ ...TEST_CONFIG, ...patch } as typeof TEST_CONFIG);
    expect(make({ sites: [{ host: 'EN.wikipedia.org' }] })).toThrow(/hostname/);
    expect(make({ sites: [{ host: '127.0.0.1' }] })).toThrow(/hostname/);
    expect(make({ sites: [{ host: 'localhost' }] })).toThrow(/hostname/);
    expect(make({ sites: [{ host: 'a.org/x' }] })).toThrow(/hostname/);
    expect(make({ sites: [{ host: 'a.org', startPath: 'x' }] })).toThrow(/start path/);
    expect(make({ sites: [{ host: 'a.org' }, { host: 'a.org' }] })).toThrow(/twice/);
    expect(make({ localSites: { 'demo.site': demo } })).toThrow(/pseudo-hostname/);
    expect(make({ localSites: { about: demo } })).toThrow(/pseudo-hostname/);
    expect(make({ userAgent: 'Gopherhole\r\nCookie: x' })).toThrow(/userAgent/);
    expect(make({ gopherPort: 70000 })).toThrow(/gopherPort/);
    expect(make({ gopherHost: 'h'.repeat(256) })).toThrow(/gopherHost/);
    expect(make({ maxBodyBytes: 0 })).toThrow(/maxBodyBytes/);
  });
});
