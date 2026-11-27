/**
 * Size and depth: no stack overflow on very deep markup, and large pages finish.
 * Nothing here reads the clock; the timing figures live in the final report, measured
 * with packages/core/scripts tooling, not in tests.
 */
import { describe, expect, it } from 'vitest';
import { compileHtml, renderNode, type CompiledPage } from './index';
import { recordingMinter, GATEWAY } from './test-helpers';

function check(page: CompiledPage): void {
  expect(page.nodes[page.rootId]?.kind).toBe('menu');
  const s = page.stats;
  expect(s.codeTokens + s.boilerplateTokens + s.contentTokens).toBe(s.rawTokens);
  for (const id of Object.keys(page.nodes)) {
    expect(renderNode(page, id, { minter: recordingMinter(), host: GATEWAY.host, port: GATEWAY.port, maxTokens: 2000 })).not.toBeNull();
  }
}

describe('deep and large input', () => {
  it.each([
    ['400k nested divs', '<div>'.repeat(400_000) + 'deep text'],
    ['100k nested tables', '<table><tr><td>'.repeat(100_000) + 'cell'],
    ['150k nested lists', '<ul><li>'.repeat(150_000) + 'item'],
    ['200k nested quotes', '<blockquote>'.repeat(200_000) + 'quote'],
    ['150k nested links and bold', '<a href="/x"><b>'.repeat(150_000) + 'x'],
    ['nested headings in links', '<a href="/x">' + '<h2>t</h2>'.repeat(50_000) + '</a>'],
    ['a heading ending in 100k links', '<h2>Title' + '<a href="/x">more</a>'.repeat(100_000) + '</h2><p>text</p>'],
    ['100k linked headings in a list', '<ul>' + '<li><h3><a href="/s">Story</a></h3><p>Teaser.</p></li>'.repeat(100_000) + '</ul>'],
    ['200k chips side by side', '<p>' + '<span class="c">w</span><time>t</time>'.repeat(100_000) + '</p>'],
    [
      '50k heading spans in one pre',
      '<pre>' + Array.from({ length: 50_000 }, (_, i) => `<span class="h2"><a class="selflink" id="section-${i + 1}" href="#section-${i + 1}">${i + 1}</a>.  T</span>\ntext\n`).join('') + '</pre>',
    ],
    ['20k printed pages', '<pre>start\n</pre>' + "<hr class='noprint'/><pre class='newpage'><span class=\"grey\">Header</span>\nline\n</pre>".repeat(20_000)],
    ['100k list-like heading spans', '<pre>' + '<span class="h2"><a class="selflink" id="section-1" href="#section-1">1</a>   Item.</span>\n'.repeat(100_000) + '</pre>'],
  ])('%s', (_name, html) => {
    const page = compileHtml(html, { baseUrl: 'https://example.org/p' });
    check(page);
  }, 60_000);

  it('a 2 MB article with thousands of sections and links', () => {
    const section = (i: number): string =>
      `<h2 id="s${i}">Section ${i}</h2><p>Paragraph ${i} with <a href="/page/${i}">a link</a>, <code>code</code> and <a href="#s${(i * 7) % 3000}">a reference</a>.</p>` +
      `<ul><li>one</li><li>two</li></ul><table><tr><th>k</th><td>v${i}</td></tr><tr><th>k2</th><td>w</td></tr></table>`;
    const html = '<!doctype html><title>Big</title><main><h1>Big</h1>' + Array.from({ length: 9000 }, (_, i) => section(i)).join('\n') + '</main>';
    expect(html.length).toBeGreaterThan(2_000_000);
    const page = compileHtml(html, { baseUrl: 'https://example.org/big' });
    check(page);
    const root = page.nodes[page.rootId];
    // Title line, "Full text", 9000 sections, "Links in the text". There is no lead text before the first h2.
    expect(root?.kind === 'menu' && root.entries.length).toBe(1 + 1 + 9000 + 1);
  }, 60_000);
});
