import { demoSite } from '@gopherhole/demo-site';
import { describe, expect, it } from 'vitest';
import { htmlToMarkdown } from './markdown';

const PAGE = 'https://example.org/docs/page.html';

describe('htmlToMarkdown', () => {
  it('keeps links, made absolute against the page URL', () => {
    const md = htmlToMarkdown(
      '<p>See <a href="other.html">the other page</a>, <a href="/root">the root</a>, <a href="#part">a part</a> and <a href="https://elsewhere.net/x">elsewhere</a>.</p>',
      PAGE,
    );
    expect(md).toContain('[the other page](https://example.org/docs/other.html)');
    expect(md).toContain('[the root](https://example.org/root)');
    expect(md).toContain('[a part](https://example.org/docs/page.html#part)');
    expect(md).toContain('[elsewhere](https://elsewhere.net/x)');
  });

  it('resolves links against <base href> when there is one', () => {
    const md = htmlToMarkdown('<head><base href="/b/"></head><body><a href="x">x</a></body>', PAGE);
    expect(md).toContain('[x](https://example.org/b/x)');
  });

  it('keeps navigation: it is not a readability extraction', () => {
    const md = htmlToMarkdown('<nav><ul><li><a href="/a">Section A</a></li></ul></nav><main><p>Body</p></main><footer><a href="/c">Contact</a></footer>', PAGE);
    expect(md).toContain('[Section A](https://example.org/a)');
    expect(md).toContain('[Contact](https://example.org/c)');
    expect(md).toContain('Body');
  });

  it('removes scripts and styles, inline and in the head', () => {
    const md = htmlToMarkdown(
      '<head><style>.x{color:red}</style><script>var secret = 1;</script></head><body><p>Visible</p><script type="module">import("evil")</script><style>p{}</style></body>',
      PAGE,
    );
    expect(md).toContain('Visible');
    expect(md).not.toContain('secret');
    expect(md).not.toContain('evil');
    expect(md).not.toContain('color:red');
    expect(md).not.toContain('p{}');
  });

  it('writes tables as GFM pipe tables', () => {
    const md = htmlToMarkdown(
      '<table><caption>Rain</caption><thead><tr><th>Month</th><th>mm</th></tr></thead><tbody><tr><td>January</td><td>96</td></tr><tr><td>November</td><td>131</td></tr></tbody></table>',
      PAGE,
    );
    expect(md).toContain('Rain');
    expect(md).toContain('| Month | mm |\n| --- | --- |\n| January | 96 |\n| November | 131 |');
  });

  it('treats the first row as the header when a table has no thead', () => {
    const md = htmlToMarkdown('<table><tr><td>a|b</td><td>c</td></tr><tr><td>d</td><td>e</td></tr></table>', PAGE);
    expect(md).toContain('| a\\|b | c |\n| --- | --- |\n| d | e |');
  });

  it('uses ATX headings', () => {
    expect(htmlToMarkdown('<h2>History</h2><p>Text</p>', PAGE)).toContain('## History');
  });

  it('converts a whole demo page: far smaller than the HTML, links absolute, no script or style left', () => {
    const { html } = demoSite.fetch('/guide');
    const md = htmlToMarkdown(html, 'https://demo/guide');
    expect(md.length).toBeLessThan(html.length / 4);
    expect(md).toContain('](https://demo/');
    expect(md).not.toMatch(/\]\((?!https?:|data:|mailto:|tel:|javascript:)/);
    expect(md).not.toMatch(/<script|<style|function\s*\(/i);
    expect(md).toContain('| Month |');
  });
});
