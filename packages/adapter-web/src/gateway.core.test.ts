/**
 * The gateway on the real @gopherhole/core: compileHtml, renderNode, errorMenu, the codec
 * and the estimator. The network is still fake.
 *
 * The compiler's layout (which submenu holds a link, which node ids exist) is not part of
 * its contract and is still changing, so these tests find what they need by walking the
 * page's tree, never by position or node id.
 */
import {
  compileHtml,
  estimateTokens,
  LIMITS,
  MIN_BUDGET_TOKENS,
  parseMenu,
  parseText,
  serializeMenu,
  serializeText,
  type MenuItem,
} from '@gopherhole/core';
import { describe, expect, it } from 'vitest';
import { createGateway } from './gateway';
import type { LocalSite } from './types';
import { fakeClock, fakeNet, html, TEST_CONFIG } from './testing/fakes';
import { expectFailure } from './testing/harness';
import { followBudget, walkPage, wire } from './testing/walk';

function realSetup(localSites?: Record<string, LocalSite>) {
  const net = fakeNet();
  const clock = fakeClock();
  const gateway = createGateway(
    { ...TEST_CONFIG, ...(localSites === undefined ? {} : { localSites }) },
    { now: clock.now, setTimer: clock.setTimer, lookup: net.lookup, transport: net.transport },
  );
  return { net, gateway };
}

function checkLimits(items: readonly MenuItem[]) {
  for (const item of items) {
    expect(Array.from(item.display).length).toBeLessThan(LIMITS.displayCodePoints);
    expect(Buffer.byteLength(item.selector)).toBeLessThanOrEqual(LIMITS.selectorBytes);
    expect(/[\t\r\n\0]/.test(item.type + item.display + item.selector + item.host)).toBe(false);
  }
}

const FRONT_PAGE =
  '<title>Front page</title><main><h1>Front page</h1>' +
  Array.from({ length: 30 }, (_, i) => `<p><a href="/story/${i}">Story number ${i} with a fairly long headline</a></p>`).join('') +
  '<form action="/search"><input name="q"></form></main>';

const synthetic: LocalSite = {
  title: 'Synthetic test site',
  fetch: (p) => (p === '/' ? { status: 200, html: FRONT_PAGE } : { status: 404, html: '' }),
};

describe('gateway on the real core', () => {
  it('serves a root menu that survives the real codec round trip, within the limits', async () => {
    const { gateway } = realSetup({ demo: synthetic });
    const res = await gateway.resolve('');
    expect(res.kind).toBe('menu');
    if (res.kind !== 'menu') return;
    checkLimits(res.menu.items);
    expect(parseMenu(serializeMenu(res.menu))).toEqual(res.menu);
    expect(res.menu.items.filter((i) => i.type !== 'i').map((i) => [i.type, i.selector])).toEqual([
      ['1', 'en.wikipedia.org/wiki/Main_Page'],
      ['1', 'docs.python.org'],
      ['1', 'www.rfc-editor.org'],
      ['1', 'demo'],
      ['0', 'about'],
    ]);
  });

  it('cuts the about document to the minimum budget, and the continuations rebuild it', async () => {
    const { gateway } = realSetup();
    const whole = await gateway.resolve('about');
    if (whole.kind !== 'text') throw new Error('text expected');
    const { pieces, lines } = await followBudget(gateway, 'about', MIN_BUDGET_TOKENS);
    expect(pieces.length).toBeGreaterThan(1);
    expect(lines).toEqual(whole.doc.lines);
    expect(pieces[0]?.kind === 'text' && pieces[0].doc.lines.at(-1)).toMatch(/about@\d+/);
    expect(parseText(serializeText(whole.doc))).toEqual(whole.doc);
  });

  it('cuts every menu of a long page to a budget, and following "more" reaches every item once', async () => {
    const { gateway } = realSetup({ demo: synthetic });
    const tree = await walkPage(gateway, 'demo');
    checkLimits(tree.items.map((x) => x.item));
    expect(tree.items.filter((x) => x.item.type === '1' && /^demo\/story\/\d+$/.test(x.item.selector))).toHaveLength(30);
    for (const budget of [MIN_BUDGET_TOKENS, 600, 1500]) {
      for (const [selector, whole] of tree.nodes) {
        const { items, lines } = await followBudget(gateway, selector, budget);
        if (whole.kind === 'menu') expect(items).toEqual(whole.menu.items);
        else expect(lines).toEqual(whole.doc.lines);
      }
    }
    expect(tree.items.find((x) => x.item.type === '7')?.item.selector).toBe('demo/search#?q');
  });

  it('reports failures through the real errorMenu', async () => {
    const { gateway } = realSetup();
    const res = await gateway.resolve('example.com/');
    expect(res).toEqual({
      kind: 'menu',
      selector: 'example.com/',
      menu: { items: [{ type: '3', display: 'The gateway does not serve example.com.', selector: '', host: 'gopher.test', port: 70 }] },
    });
    expectFailure(await gateway.resolve('', { maxTokens: MIN_BUDGET_TOKENS - 1 }), new RegExp(`at least ${MIN_BUDGET_TOKENS}`));
  });

  it('mints short ids the real renderer accepts for served links past 255 bytes, wherever the link sits', async () => {
    const { net, gateway } = realSetup();
    const longPath = `/wiki/${'Long_'.repeat(70)}`;
    net.route(
      'https://en.wikipedia.org/wiki/I',
      html('Index', `<main><p>See <a href="${longPath}">Long</a> and <a href="https://example.com/${'x'.repeat(300)}">Far</a>.</p></main>`),
    );
    net.route(`https://en.wikipedia.org${longPath}`, html('Long page', '<main><p>Arrived.</p></main>'));
    const tree = await walkPage(gateway, 'en.wikipedia.org/wiki/I');
    checkLimits(tree.items.map((x) => x.item));
    const long = tree.items.filter((x) => (x.item.type === '1' || x.item.type === 'h') && x.item.display === 'Long');
    expect(long.length).toBeGreaterThanOrEqual(1);
    for (const { item } of long) {
      expect(item.type).toBe('1');
      expect(item.selector).toMatch(/^~[0-9a-f]{16}$/);
    }
    // The external link is too long for an `h` item, so the renderer drops it.
    expect(tree.items.filter((x) => x.item.type === 'h' && x.item.display === 'Far')).toEqual([]);
    const followed = tree.outbound.find((x) => x.item.selector === long[0]?.item.selector);
    expect(followed?.response).toMatchObject({ kind: 'menu', sourceUrl: `https://en.wikipedia.org${longPath}` });
  });

  it('serves plain text without the renderer cutting long lines', async () => {
    const { net, gateway } = realSetup();
    const long = 'word '.repeat(100).trim(); // 499 code points
    net.route('https://www.rfc-editor.org/rfc/x.txt', { status: 200, headers: { 'content-type': 'text/plain' }, body: `Title\n${long}\n` });
    const res = await gateway.resolve('www.rfc-editor.org/rfc/x.txt#text');
    if (res.kind !== 'text') throw new Error('text expected');
    expect(res.doc.lines.join('')).toBe(`Title${long}`);
    expect(res.doc.lines.some((l) => l.endsWith('…'))).toBe(false);
  });

  it('measures the root menu for inspect with the real compiler, serializer and estimator', async () => {
    const { gateway } = realSetup({ demo: synthetic });
    const info = await gateway.inspect('demo');
    const res = await gateway.resolve('demo');
    const stats = compileHtml(FRONT_PAGE, { baseUrl: 'https://demo/' }).stats;
    expect(info).toEqual({
      selector: 'demo',
      url: 'https://demo/',
      title: 'Front page',
      stats,
      menuBytes: Buffer.byteLength(wire(res)),
      menuTokens: estimateTokens(wire(res)),
    });
  });

  it('compiles a real page: anchors, links and search, found wherever they are', async () => {
    const { net, gateway } = realSetup();
    const route = html(
      'Gopher (protocol) - Wikipedia',
      '<main><h1>Gopher (protocol)</h1><p>The Gopher protocol is a protocol for distributing documents.</p>' +
        '<h2 id="History">History</h2><p>It was released in 1991.</p>' +
        '<p>See <a href="/wiki/RFC_1436">RFC 1436</a> and <a href="https://example.com/">elsewhere</a>.</p>' +
        '<form action="/w/index.php"><input type="search" name="search"></form></main>',
    );
    net.route('https://en.wikipedia.org/wiki/Gopher_(protocol)', route);
    const tree = await walkPage(gateway, 'en.wikipedia.org/wiki/Gopher_(protocol)');
    checkLimits(tree.items.map((x) => x.item));
    const bySelector = (s: string) => tree.items.some((x) => x.item.selector === s);
    expect(bySelector('en.wikipedia.org/wiki/RFC_1436')).toBe(true);
    expect(bySelector('URL:https://example.com/')).toBe(true);
    expect(tree.items.find((x) => x.item.type === '7')?.item.selector).toBe('en.wikipedia.org/w/index.php#?search');

    // The anchor opens whichever node the compiler says holds it (the root, for a section
    // this small), and that node or one under it holds the section's text.
    const compiled = compileHtml(route.body as string, { baseUrl: 'https://en.wikipedia.org/wiki/Gopher_(protocol)' });
    expect(Object.hasOwn(compiled.anchors, 'History')).toBe(true);
    const expected = compiled.anchors.History as string;
    const history = await gateway.resolve('en.wikipedia.org/wiki/Gopher_(protocol)#:History');
    expect(history.pageSelector).toBe('en.wikipedia.org/wiki/Gopher_(protocol)');
    expect(history.selector).toBe(
      expected === compiled.rootId ? 'en.wikipedia.org/wiki/Gopher_(protocol)' : `en.wikipedia.org/wiki/Gopher_(protocol)#${expected}`,
    );
    const under = await walkFrom(gateway, history.selector);
    expect(under.some((r) => wire(r).includes('1991'))).toBe(true);
  });
});

/** The response at `selector` and every in-page response below it. */
async function walkFrom(gateway: ReturnType<typeof realSetup>['gateway'], selector: string) {
  const start = await gateway.resolve(selector);
  const out = [start];
  const seen = new Set([selector]);
  for (let i = 0; i < out.length; i++) {
    const res = out[i];
    if (res?.kind !== 'menu') continue;
    for (const item of res.menu.items) {
      if ((item.type !== '1' && item.type !== '0') || seen.has(item.selector)) continue;
      seen.add(item.selector);
      const next = await gateway.resolve(item.selector);
      if (next.pageSelector === start.pageSelector) out.push(next);
    }
  }
  return out;
}
