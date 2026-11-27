/**
 * `static`: what each arm would hand to a model for a page, measured without a model.
 * Bytes are exact UTF-8 lengths of the tool output. Token figures are `estimateTokens`
 * from @gopherhole/core (ceil(bytes / 4)): estimates, not a model's count.
 *
 * For every page, through one gateway (one fetch per page, shared by all arms):
 * - html: the text `fetch_html` returns;
 * - markdown: the text `fetch_markdown` returns;
 * - Gopherhole root menu: the text `menu({ target: url })` returns;
 * - Gopherhole root + full text: the root menu plus the page's "Full text" document (node
 *   `full`, which core adds to a page with two or more text documents): the whole page in
 *   two calls. `null` for a page without one;
 * - Gopherhole whole tree: the root menu plus every other menu and document of the page,
 *   as `menu` and `read` return them, without `full`: the whole page by walking the tree.
 * `full` holds the same text as the other documents together, so it is never added to the
 * tree's sum; the two are separate readings of "the whole page". `gopherholeAllNodes` in
 * the JSON, which does add it, is kept only for reference. An agent normally reads only
 * the branch it needs, so both are upper bounds of a typical read.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Gateway } from '@gopherhole/adapter-web';
import { estimateTokens } from '@gopherhole/core';
import { demoPaths } from '@gopherhole/demo-site';
import type { AgentTools } from '@gopherhole/server';
import { createHtmlArm, createMarkdownArm } from './arms/tools';
import { REAL_PAGES } from './config';
import { isReadingCopy, walkPage, type WalkedNode } from './walk';

export interface Size {
  readonly bytes: number;
  readonly estimatedTokens: number;
}

export type PageSizes =
  | {
      readonly ok: true;
      readonly url: string;
      readonly group: 'demo' | 'real';
      /** The URL the page came from, after redirects. */
      readonly fetchedUrl: string;
      readonly html: Size;
      readonly markdown: Size;
      readonly gopherholeRoot: Size;
      /** Root menu and every other node except the full-text reading copy. */
      readonly gopherholeTree: Size & { readonly nodes: number; readonly complete: boolean };
      /** The `full` document alone; `null` when the page has none. */
      readonly gopherholeFullText: Size | null;
      /** Root menu + `full`: the whole page in two calls. `null` when the page has no `full`. */
      readonly gopherholeRootPlusFull: Size | null;
      /** Every node, the reading copy included. */
      readonly gopherholeAllNodes: Size & { readonly nodes: number };
      /** Exact ratios of bytes. */
      readonly ratios: {
        readonly markdownToHtml: number;
        readonly rootToMarkdown: number;
        /** `null` when the page has no `full`. */
        readonly rootPlusFullToMarkdown: number | null;
        readonly treeToMarkdown: number;
      };
    }
  | { readonly ok: false; readonly url: string; readonly group: 'demo' | 'real'; readonly error: string };

export interface GroupTotals {
  readonly pages: number;
  readonly html: Size;
  readonly markdown: Size;
  readonly gopherholeRoot: Size;
  readonly gopherholeTree: Size;
  /** Over the pages that have a `full` document only. */
  readonly gopherholeRootPlusFull: Size & { readonly pages: number; readonly markdownOfThosePages: Size };
}

export interface StaticSizes {
  readonly schema: 'gopherhole-bench-static/1';
  readonly generatedAt: string;
  readonly generatedBy: string;
  readonly note: string;
  readonly estimator: string;
  readonly pages: readonly PageSizes[];
  readonly totals: { readonly demo: GroupTotals; readonly real: GroupTotals };
}

export const NOTE =
  'Computed directly from the pages, with no model involved. Bytes are exact UTF-8 lengths of the text each arm\'s ' +
  'tool returns. Token figures are estimates from the project estimator, not counts from a model tokenizer. ' +
  'Gopherhole is shown three ways: the root menu alone; the root menu plus the page\'s "Full text" document (the ' +
  'whole page in two calls, on pages that have one); and the whole tree (the root menu plus every other menu and ' +
  'document, without "Full text", which repeats their text and is never added to them). An agent normally reads ' +
  'only the branch it needs, so the last two are more than a typical read.';

export const ESTIMATOR = 'estimateTokens from @gopherhole/core: ceil(UTF-8 bytes / 4). An estimate, not a model tokenizer.';

export interface PageRef {
  readonly url: string;
  readonly group: 'demo' | 'real';
}

/** Every page of the demo site, a search result page, and the real pages in `REAL_PAGES`. */
export function staticPages(options: { real: boolean }): PageRef[] {
  const demo: PageRef[] = [...demoPaths, '/search?sort=relevance&q=pier'].map((path) => ({ url: `https://demo${path}`, group: 'demo' }));
  const real: PageRef[] = options.real ? REAL_PAGES.map((url) => ({ url, group: 'real' })) : [];
  return [...demo, ...real];
}

const size = (text: string): Size => ({ bytes: Buffer.byteLength(text, 'utf8'), estimatedTokens: estimateTokens(text) });

const sumNodes = (nodes: readonly WalkedNode[]): Size => ({
  bytes: nodes.reduce((a, n) => a + n.bytes, 0),
  estimatedTokens: nodes.reduce((a, n) => a + n.estimatedTokens, 0),
});

function slug(url: string): string {
  return url.replace(/^https:\/\//, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 120);
}

export interface MeasureOptions {
  /** Also writes each page as every arm returns it into this directory, for checking task answers. */
  readonly savePagesDir?: string;
  readonly log?: (line: string) => void;
}

export async function measurePage(gateway: Gateway, agentTools: AgentTools, ref: PageRef, options: MeasureOptions = {}): Promise<PageSizes> {
  const htmlArm = createHtmlArm(gateway);
  const markdownArm = createMarkdownArm(gateway);
  // The first call fetches the page; every later call below is a hit on the same cache entry.
  const html = await htmlArm.call('fetch_html', { url: ref.url });
  if (html.isError) return { ok: false, url: ref.url, group: ref.group, error: html.text.replace(/^Error: /, '') };
  const source = await gateway.source(ref.url);
  const markdown = await markdownArm.call('fetch_markdown', { url: ref.url });
  const tree = await walkPage(gateway, agentTools, ref.url);
  if (markdown.isError || !tree.ok || !source.ok) {
    const error = markdown.isError ? markdown.text : !tree.ok ? tree.error : 'source failed after the first fetch';
    return { ok: false, url: ref.url, group: ref.group, error };
  }
  const copy = tree.nodes.filter((n) => isReadingCopy(tree.pageSelector, n.selector));
  const rest = tree.nodes.filter((n) => !isReadingCopy(tree.pageSelector, n.selector));
  const treeSize = sumNodes(rest);
  if (options.savePagesDir !== undefined) {
    mkdirSync(options.savePagesDir, { recursive: true });
    const base = join(options.savePagesDir, slug(ref.url));
    writeFileSync(`${base}.html.txt`, html.text);
    writeFileSync(`${base}.md`, markdown.text);
    writeFileSync(`${base}.gopher.txt`, tree.nodes.map((n) => `=== ${n.tool} ${n.selector}\n${n.text}`).join('\n'));
  }
  const htmlSize = size(html.text);
  const markdownSize = size(markdown.text);
  const root = tree.nodes[0] as WalkedNode;
  const rootSize: Size = { bytes: root.bytes, estimatedTokens: root.estimatedTokens };
  const fullSize = copy.length === 0 ? null : sumNodes(copy);
  const rootPlusFull = fullSize === null ? null : sumNodes([root, ...copy]);
  return {
    ok: true,
    url: ref.url,
    group: ref.group,
    fetchedUrl: source.url,
    html: htmlSize,
    markdown: markdownSize,
    gopherholeRoot: rootSize,
    gopherholeTree: { ...treeSize, nodes: rest.length, complete: tree.complete },
    gopherholeFullText: fullSize,
    gopherholeRootPlusFull: rootPlusFull,
    gopherholeAllNodes: { ...sumNodes(tree.nodes), nodes: tree.nodes.length },
    ratios: {
      markdownToHtml: markdownSize.bytes / htmlSize.bytes,
      rootToMarkdown: rootSize.bytes / markdownSize.bytes,
      rootPlusFullToMarkdown: rootPlusFull === null ? null : rootPlusFull.bytes / markdownSize.bytes,
      treeToMarkdown: treeSize.bytes / markdownSize.bytes,
    },
  };
}

function totalsOf(pages: readonly PageSizes[], group: 'demo' | 'real'): GroupTotals {
  const ok = pages.filter((p): p is Extract<PageSizes, { ok: true }> => p.ok && p.group === group);
  const sum = (pick: (p: (typeof ok)[number]) => Size): Size => ({
    bytes: ok.reduce((a, p) => a + pick(p).bytes, 0),
    estimatedTokens: ok.reduce((a, p) => a + pick(p).estimatedTokens, 0),
  });
  const withFull = ok.filter((p) => p.gopherholeRootPlusFull !== null);
  const sumOf = (pages: typeof ok, pick: (p: (typeof ok)[number]) => Size): Size => ({
    bytes: pages.reduce((a, p) => a + pick(p).bytes, 0),
    estimatedTokens: pages.reduce((a, p) => a + pick(p).estimatedTokens, 0),
  });
  return {
    pages: ok.length,
    html: sum((p) => p.html),
    markdown: sum((p) => p.markdown),
    gopherholeRoot: sum((p) => p.gopherholeRoot),
    gopherholeTree: sum((p) => p.gopherholeTree),
    gopherholeRootPlusFull: {
      ...sumOf(withFull, (p) => p.gopherholeRootPlusFull as Size),
      pages: withFull.length,
      markdownOfThosePages: sumOf(withFull, (p) => p.markdown),
    },
  };
}

export async function measureStatic(
  gateway: Gateway,
  agentTools: AgentTools,
  refs: readonly PageRef[],
  options: MeasureOptions & { readonly now?: () => Date } = {},
): Promise<StaticSizes> {
  const pages: PageSizes[] = [];
  for (const ref of refs) {
    const measured = await measurePage(gateway, agentTools, ref, options);
    options.log?.(
      measured.ok
        ? `  ${ref.url}: ${measured.html.bytes} B html, ${measured.markdown.bytes} B markdown, ${measured.gopherholeTree.bytes} B tree`
        : `  ${ref.url}: unavailable (${measured.error})`,
    );
    pages.push(measured);
  }
  return {
    schema: 'gopherhole-bench-static/1',
    generatedAt: (options.now?.() ?? new Date()).toISOString(),
    generatedBy: 'npm run bench -- static',
    note: NOTE,
    estimator: ESTIMATOR,
    pages,
    totals: { demo: totalsOf(pages, 'demo'), real: totalsOf(pages, 'real') },
  };
}

const n = (value: number): string => value.toLocaleString('en-US');
const ratio = (value: number | null): string => (value !== null && Number.isFinite(value) ? value.toFixed(2) : '–');
const label = (url: string): string => url.replace(/^https:\/\//, '');
const cells = (s: Size | null): string => (s === null ? '– | –' : `${n(s.bytes)} | ${n(s.estimatedTokens)}`);

export function renderStaticTable(sizes: StaticSizes): string {
  const out: string[] = [];
  out.push('# Static sizes: what each arm hands to a model');
  out.push('');
  out.push(`Generated ${sizes.generatedAt} by \`${sizes.generatedBy}\` from static-sizes.json, next to this file. Do not edit by hand.`);
  out.push('');
  out.push(sizes.note);
  out.push('');
  out.push(`Token columns (≈ tok) are estimates: ${sizes.estimator}`);
  out.push('');
  out.push('Ratios are of bytes, rounded to 2 decimals here; the exact values are in the JSON file.');
  out.push('');
  out.push(
    '| Page | HTML bytes | HTML ≈ tok | Markdown bytes | Markdown ≈ tok | GH root menu bytes | GH root ≈ tok | GH root + full text bytes | GH root + full ≈ tok | GH whole tree bytes | GH tree ≈ tok | Tree nodes | Markdown ÷ HTML | GH root ÷ Markdown | GH root + full ÷ Markdown | GH tree ÷ Markdown |',
  );
  out.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const p of sizes.pages) {
    if (!p.ok) {
      out.push(`| ${label(p.url)} | unavailable: ${p.error.replace(/\|/g, '\\|')} | | | | | | | | | | | | | | |`);
      continue;
    }
    out.push(
      `| ${label(p.url)} | ${cells(p.html)} | ${cells(p.markdown)} | ${cells(p.gopherholeRoot)} | ${cells(p.gopherholeRootPlusFull)} | ${cells(p.gopherholeTree)} | ` +
        `${p.gopherholeTree.nodes}${p.gopherholeTree.complete ? '' : ' (walk incomplete)'} | ` +
        `${ratio(p.ratios.markdownToHtml)} | ${ratio(p.ratios.rootToMarkdown)} | ${ratio(p.ratios.rootPlusFullToMarkdown)} | ${ratio(p.ratios.treeToMarkdown)} |`,
    );
  }
  for (const group of ['demo', 'real'] as const) {
    const t = sizes.totals[group];
    if (t.pages === 0) continue;
    const f = t.gopherholeRootPlusFull;
    out.push(
      `| **All ${group === 'demo' ? 'demo-site' : 'real'} pages measured (${t.pages})** | ${cells(t.html)} | ${cells(t.markdown)} | ${cells(t.gopherholeRoot)} | ` +
        `${f.pages === 0 ? '– | –' : `${n(f.bytes)} (${f.pages} pages) | ${n(f.estimatedTokens)}`} | ${cells(t.gopherholeTree)} | | ` +
        `${ratio(t.markdown.bytes / t.html.bytes)} | ${ratio(t.gopherholeRoot.bytes / t.markdown.bytes)} | ` +
        `${f.pages === 0 ? '–' : ratio(f.bytes / f.markdownOfThosePages.bytes)} | ${ratio(t.gopherholeTree.bytes / t.markdown.bytes)} |`,
    );
  }
  const unavailable = sizes.pages.filter((p) => !p.ok);
  out.push('');
  out.push(
    unavailable.length === 0
      ? 'Every page in the list was available.'
      : `${unavailable.length} page(s) could not be fetched and are listed as unavailable; they are left out of the totals.`,
  );
  out.push('');
  out.push(
    'GH = Gopherhole. HTML = the `fetch_html` tool, Markdown = the `fetch_markdown` tool (both start with a one-line `URL:` header), ' +
      'GH root menu = `menu` on the page URL; GH root + full text = the root menu plus `read` of the page\'s "Full text" document ' +
      '(– where the page has none); GH whole tree = the root menu plus every other menu and document of the page through `menu` and ' +
      '`read`, without "Full text". Totals are sums over the pages above; the root + full text total covers only the pages that have ' +
      'one, and its ratio is to the markdown of those same pages.',
  );
  out.push('');
  return out.join('\n');
}
