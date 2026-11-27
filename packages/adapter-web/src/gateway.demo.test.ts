/**
 * The whole stack on real pages: the bundled demo site (packages/demo-site) served from
 * memory, through the real compiler and renderer. No network, no DNS.
 *
 * Nothing here assumes where the compiler puts an item: the tests walk each page's
 * tree and look for what they need.
 */
import { compileHtml, estimateTokens, LIMITS, MIN_BUDGET_TOKENS, serializeMenu, type MenuItem } from '@gopherhole/core';
import { demoPaths, demoSite } from '@gopherhole/demo-site';
import { describe, expect, it } from 'vitest';
import { createGateway } from './gateway';
import type { LocalSite } from './types';
import { fakeClock, fakeNet, TEST_CONFIG } from './testing/fakes';
import { followBudget, isFailure, walkPage } from './testing/walk';

function demoGateway() {
  const net = fakeNet();
  const clock = fakeClock();
  let fetches = 0;
  const counted: LocalSite = {
    title: demoSite.title,
    fetch: (p) => {
      fetches++;
      return demoSite.fetch(p);
    },
  };
  const gateway = createGateway(
    { ...TEST_CONFIG, localSites: { demo: counted } },
    { now: clock.now, setTimer: clock.setTimer, lookup: net.lookup, transport: net.transport },
  );
  return { gateway, net, fetches: () => fetches };
}

const selectorOf = (path: string) => (path === '/' ? 'demo' : `demo${path}`);

function checkLimits(items: readonly MenuItem[]) {
  for (const item of items) {
    expect(Array.from(item.display).length).toBeLessThan(LIMITS.displayCodePoints);
    expect(Buffer.byteLength(item.selector)).toBeLessThanOrEqual(LIMITS.selectorBytes);
    expect(/[\t\r\n\0]/.test(item.type + item.display + item.selector + item.host)).toBe(false);
  }
}

/** A followed link must land on a real demo page: no error, and a path the site serves. */
function expectDemoPage(response: Awaited<ReturnType<ReturnType<typeof demoGateway>['gateway']['resolve']>>, from: string) {
  expect(isFailure(response), `${from} -> ${response.selector}`).toBe(false);
  expect(response.sourceUrl, `${from} -> ${response.selector}`).toBeDefined();
  const url = new URL(response.sourceUrl ?? '');
  expect(url.hostname).toBe('demo');
  expect(demoPaths, `${from} -> ${url.href}`).toContain(url.pathname);
}

describe('the demo site through the real compiler', () => {
  it('resolves every path the site serves to a menu within the limits', async () => {
    const { gateway, net } = demoGateway();
    expect(demoPaths.length).toBeGreaterThan(5);
    for (const path of demoPaths) {
      const res = await gateway.resolve(selectorOf(path));
      expect(res.kind, path).toBe('menu');
      expect(isFailure(res), path).toBe(false);
      expect(res).toMatchObject({ selector: selectorOf(path), pageSelector: selectorOf(path), sourceUrl: `https://demo${path}` });
      expect(typeof res.title).toBe('string');
      if (res.kind === 'menu') checkLimits(res.menu.items);
    }
    expect(net.requests).toHaveLength(0);
    expect(net.lookups).toHaveLength(0);
  });

  it('follows every type 1 and type 0 item of the home page one level deep without an error', async () => {
    const { gateway } = demoGateway();
    const tree = await walkPage(gateway, 'demo');
    checkLimits(tree.items.map((x) => x.item));
    expect(tree.nodes.size).toBeGreaterThan(3);
    for (const res of tree.nodes.values()) {
      expect(isFailure(res), res.selector).toBe(false);
      expect(res.pageSelector).toBe('demo');
      expect(typeof res.title).toBe('string');
    }
    expect(tree.outbound.length).toBeGreaterThan(5);
    for (const { item, response } of tree.outbound) {
      expect(item.type).toBe('1');
      expectDemoPage(response, 'demo');
      if (response.kind === 'menu') checkLimits(response.menu.items);
    }
    // No link on the home page left as an external link to the demo host itself.
    expect(tree.items.filter((x) => x.item.type === 'h' && x.item.selector.startsWith('URL:https://demo'))).toEqual([]);
  });

  it('resolves the relative links of deeper pages to the right pages', async () => {
    const { gateway } = demoGateway();
    const deep = demoPaths.filter((p) => p.split('/').length > 2);
    expect(deep.length).toBeGreaterThan(3);
    for (const path of deep) {
      const tree = await walkPage(gateway, selectorOf(path));
      expect(tree.outbound.length, path).toBeGreaterThan(0);
      for (const { response } of tree.outbound) expectDemoPage(response, path);
    }
  });

  it('runs a type 7 search from the home page, and the result links resolve', async () => {
    const { gateway } = demoGateway();
    const home = await walkPage(gateway, 'demo');
    const search = home.items.find((x) => x.item.type === '7')?.item;
    expect(search).toBeDefined();
    const results = await gateway.resolve(search?.selector ?? '', { search: 'pier' });
    expect(results.kind).toBe('menu');
    expect(isFailure(results)).toBe(false);
    const url = new URL(results.sourceUrl ?? '');
    expect(url.pathname).toBe('/search');
    expect(url.searchParams.get('q')).toBe('pier');
    expect(url.searchParams.get('sort')).toBe('relevance'); // the hidden field, kept before q
    expect(results.pageSelector).toBe(results.selector);

    const tree = await walkPage(gateway, results.selector);
    expect(tree.outbound.length).toBeGreaterThan(0);
    for (const { response } of tree.outbound) expectDemoPage(response, results.selector);
    expect(tree.outbound.map((x) => new URL(x.response.sourceUrl ?? '').pathname)).toContain('/archive/1974-pier-storm');
  });

  it('opens demo/guide#:history on the node that holds the History section', async () => {
    const { gateway } = demoGateway();
    const compiled = compileHtml(demoSite.fetch('/guide').html, { baseUrl: 'https://demo/guide' });
    expect(Object.hasOwn(compiled.anchors, 'history')).toBe(true);
    const expected = compiled.anchors.history as string;
    const res = await gateway.resolve('demo/guide#:history');
    expect(isFailure(res)).toBe(false);
    expect(res.selector).toBe(expected === compiled.rootId ? 'demo/guide' : `demo/guide#${expected}`);
    expect(res.title).toBe(compiled.nodes[expected]?.title);
    expect(res.pageSelector).toBe('demo/guide');
    // The same through a URL with a fragment, as a link on another page would give it.
    expect(gateway.toSelector('https://demo/guide#history')).toBe('demo/guide#:history');
  });

  it('inspects a page and hands out its source from the same cache entry', async () => {
    const { gateway, fetches } = demoGateway();
    const html = demoSite.fetch('/guide').html;
    const root = await gateway.resolve('demo/guide');
    const info = await gateway.inspect('demo/guide#:history');
    const source = await gateway.source('demo/guide');
    const byUrl = await gateway.source('https://demo/guide#history');
    expect(fetches()).toBe(1);
    expect(info).toEqual({
      selector: 'demo/guide',
      url: 'https://demo/guide',
      title: root.title,
      stats: compileHtml(html, { baseUrl: 'https://demo/guide' }).stats,
      menuBytes: Buffer.byteLength(root.kind === 'menu' ? serializeMenu(root.menu) : ''),
      menuTokens: estimateTokens(root.kind === 'menu' ? serializeMenu(root.menu) : ''),
    });
    expect(info?.stats.rawBytes).toBe(Buffer.byteLength(html));
    expect(source).toEqual({ ok: true, selector: 'demo/guide', url: 'https://demo/guide', html });
    expect(byUrl).toEqual(source);
    expect(await gateway.source('demo/no-such-page')).toEqual({ ok: false, error: 'That page is not on this site (404).' });
  });

  it('walks the long guide page under a budget, and following next rebuilds every node', async () => {
    const { gateway } = demoGateway();
    const tree = await walkPage(gateway, 'demo/guide');
    expect(tree.nodes.size).toBeGreaterThan(10);
    let cut = 0;
    for (const budget of [MIN_BUDGET_TOKENS, 800]) {
      for (const [selector, whole] of tree.nodes) {
        const { pieces, items, lines } = await followBudget(gateway, selector, budget);
        if (pieces.length > 1) cut++;
        for (const p of pieces) expect(p.pageSelector).toBe('demo/guide');
        if (whole.kind === 'menu') expect(items, selector).toEqual(whole.menu.items);
        else expect(lines, selector).toEqual(whole.doc.lines);
      }
    }
    expect(cut).toBeGreaterThan(0); // the budget really did cut something
  });
});
