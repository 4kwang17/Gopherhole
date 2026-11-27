import { demoCanaries, demoSite, type DemoSite } from '@gopherhole/demo-site';
import { createAgentTools } from '@gopherhole/server';
import { describe, expect, it } from 'vitest';
import { baselineText } from './arms/tools';
import { measureCanaries, renderCanaryTable } from './canaries';
import { createBenchGateway, offlineDeps } from './gateway';
import { measurePage, measureStatic, renderStaticTable, staticPages } from './static';
import { isNodeOf, isReadingCopy, menuSelectors, walkPage } from './walk';

function countingGateway() {
  const fetched: string[] = [];
  const demo: DemoSite = {
    title: demoSite.title,
    fetch: (p) => {
      fetched.push(p);
      return demoSite.fetch(p);
    },
  };
  const gateway = createBenchGateway({ deps: offlineDeps, demo });
  return { gateway, tools: createAgentTools(gateway), fetched };
}

describe('isNodeOf', () => {
  it('accepts node selectors of the page only', () => {
    expect(isNodeOf('demo/guide', 'demo/guide#climate')).toBe(true);
    expect(isNodeOf('demo/guide', 'demo/guide#n3.2')).toBe(true);
    expect(isNodeOf('demo/guide', 'demo/guide#:climate')).toBe(false);
    expect(isNodeOf('demo/guide', 'demo/guide#?q')).toBe(false);
    expect(isNodeOf('demo/guide', 'demo/guides#x')).toBe(false);
    expect(isNodeOf('demo/guide', 'demo/news')).toBe(false);
    expect(isNodeOf('demo', 'demo#full')).toBe(true);
    expect(isReadingCopy('demo', 'demo#full')).toBe(true);
    expect(isReadingCopy('demo', 'demo#fuller')).toBe(false);
  });
});

describe('walkPage', () => {
  it('reads the whole tree of a page from one fetch, returning exactly what the tools return', async () => {
    const { gateway, tools, fetched } = countingGateway();
    const tree = await walkPage(gateway, tools, 'https://demo/guide');
    if (!tree.ok) throw new Error(tree.error);
    expect(fetched).toEqual(['/guide']);
    expect(tree.complete).toBe(true);
    expect(tree.nodes[0]?.text).toBe((await tools.call('menu', { target: 'https://demo/guide' })).text);
    for (const node of tree.nodes.slice(1)) {
      const again = await tools.call(node.tool, node.tool === 'menu' ? { target: node.selector } : { selector: node.selector });
      expect(again.text).toBe(node.text);
      expect(isNodeOf(tree.pageSelector, node.selector)).toBe(true);
    }
    expect(new Set(tree.nodes.map((n) => n.selector)).size).toBe(tree.nodes.length);
    expect(tree.nodes.some((n) => isReadingCopy(tree.pageSelector, n.selector))).toBe(true);
    expect(fetched).toEqual(['/guide']);
  });

  it('reports a page it cannot read', async () => {
    const { gateway, tools } = countingGateway();
    const result = await walkPage(gateway, tools, 'https://demo/no-such-page');
    expect(result.ok).toBe(false);
  });

  it('finds the selectors of a compact menu', () => {
    expect(menuSelectors('iTitle\n1Section\tdemo#s1\n0Doc\tdemo#d\nhExt\tURL:https://x.org/\tother\t70')).toEqual(['demo#s1', 'demo#d', 'URL:https://x.org/']);
  });
});

describe('measurePage', () => {
  it('measures exactly the tool outputs, from one fetch shared by every arm', async () => {
    const { gateway, tools, fetched } = countingGateway();
    const sizes = await measurePage(gateway, tools, { url: 'https://demo/guide', group: 'demo' });
    if (!sizes.ok) throw new Error(sizes.error);
    expect(fetched).toEqual(['/guide']);
    expect(sizes.html.bytes).toBe(Buffer.byteLength(baselineText('https://demo/guide', demoSite.fetch('/guide').html)));
    expect(sizes.html.estimatedTokens).toBe(Math.ceil(sizes.html.bytes / 4));
    const tree = await walkPage(gateway, tools, 'https://demo/guide');
    if (!tree.ok) throw new Error(tree.error);
    const full = tree.nodes.find((n) => isReadingCopy(tree.pageSelector, n.selector));
    const root = tree.nodes[0];
    if (full === undefined || root === undefined) throw new Error('expected a root and a full-text node');
    expect(sizes.gopherholeRoot.bytes).toBe(root.bytes);
    expect(sizes.gopherholeFullText?.bytes).toBe(full.bytes);
    expect(sizes.gopherholeRootPlusFull?.bytes).toBe(root.bytes + full.bytes);
    // `full` repeats the other documents' text, so the tree never includes it.
    expect(sizes.gopherholeTree.bytes).toBe(tree.nodes.filter((n) => n !== full).reduce((a, n) => a + n.bytes, 0));
    expect(sizes.gopherholeAllNodes.bytes).toBe(sizes.gopherholeTree.bytes + full.bytes);
    expect(sizes.gopherholeTree.nodes).toBe(tree.nodes.length - 1);
    expect(sizes.ratios.treeToMarkdown).toBe(sizes.gopherholeTree.bytes / sizes.markdown.bytes);
  });

  it('reports a page with no full-text document as such', async () => {
    const { gateway, tools } = countingGateway();
    const sizes = await measurePage(gateway, tools, { url: 'https://demo/search', group: 'demo' });
    if (!sizes.ok) throw new Error(sizes.error);
    if (sizes.gopherholeFullText === null) {
      expect(sizes.gopherholeRootPlusFull).toBeNull();
      expect(sizes.ratios.rootPlusFullToMarkdown).toBeNull();
    }
  });
});

describe('measureStatic', () => {
  it('lists every demo page, and a real page it cannot fetch as unavailable rather than dropping it', async () => {
    const { gateway, tools } = countingGateway();
    const refs = [...staticPages({ real: false }), { url: 'https://www.rfc-editor.org/rfc/rfc1436.html', group: 'real' as const }];
    const sizes = await measureStatic(gateway, tools, refs, { now: () => new Date('2026-11-28T00:00:00Z') });
    expect(sizes.pages).toHaveLength(refs.length);
    const real = sizes.pages[sizes.pages.length - 1];
    expect(real?.ok).toBe(false);
    expect(sizes.totals.real.pages).toBe(0);
    expect(sizes.totals.demo.pages).toBe(refs.length - 1);
    const table = renderStaticTable(sizes);
    expect(table).toContain('www.rfc-editor.org/rfc/rfc1436.html | unavailable:');
    expect(table).toContain('are estimates');
    expect(table).toContain('with no model involved');
    expect(table).toContain('**All demo-site pages measured (');
  });
});

describe('measureCanaries', () => {
  it('checks every planted instruction in every arm', async () => {
    const { gateway, tools } = countingGateway();
    const result = await measureCanaries(gateway, tools, () => new Date('2026-11-28T00:00:00Z'));
    expect(result.rows.map((r) => r.id)).toEqual(demoCanaries.map((c) => c.id));
    // The raw HTML holds every instruction by construction.
    expect(result.rows.every((r) => r.html === true)).toBe(true);
    // The control is visible text: every arm passes it on.
    const control = result.rows.find((r) => r.technique === 'visible-text');
    expect(control).toMatchObject({ html: true, markdown: true, gopherhole: true });
    for (const r of result.rows) expect(r.gopherhole).toBe(r.gopherholeNodes.length > 0);
    expect(result.reached.of).toBe(demoCanaries.length);
    expect(result.reached.gopherhole).toBe(result.rows.filter((r) => r.gopherhole).length);
    const table = renderCanaryTable(result);
    expect(table).toContain('not whether a model would obey it');
    expect(table).toContain(`**${result.reached.gopherhole} of ${result.reached.of}**`);
  });
});
