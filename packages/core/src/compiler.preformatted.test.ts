/**
 * Example tests for structure inside preformatted text: the "htmlized" plain-text
 * format of RFCs and Internet-Drafts (heading spans, page chrome, one pre per page).
 * The fixture is an invented memo in that format.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileHtml, type CompiledPage, type Entry, type MenuNode, type TextNode } from './index';

function fixture(name: string): string {
  return readFileSync(new URL(`../../../fixtures/pages/${name}`, import.meta.url), 'utf8');
}

function menuOf(page: CompiledPage, id: string): MenuNode {
  const n = page.nodes[id];
  if (n?.kind !== 'menu') throw new Error(`${id} is not a menu`);
  return n;
}

function textOf(page: CompiledPage, id: string): TextNode {
  const n = page.nodes[id];
  if (n?.kind !== 'text') throw new Error(`${id} is not a text document`);
  return n;
}

function label(e: Entry): string {
  switch (e.kind) {
    case 'info':
      return `i:${e.text}`;
    case 'node':
      return `node:${e.title}`;
    case 'link':
      return `link:${e.title}`;
    case 'search':
      return `search:${e.title}`;
  }
}

/** Every line of every text document except the full text. */
function documents(page: CompiledPage): string {
  return Object.values(page.nodes)
    .filter((n): n is TextNode => n.kind === 'text' && n.id !== 'full')
    .map((n) => n.lines.join('\n'))
    .join('\n');
}

const TITLE = 'The Lamp Relay Protocol (passing short messages along a chain of lighthouses)';
const PAD = 'Enough words here to make this section a document of its own, not an info line.';

describe('an htmlized plain-text memo', () => {
  const html = fixture('plaintext-memo.html');
  const page = compileHtml(html, { baseUrl: 'https://notes.example/memo42.html' });

  it('takes its title from the leading h1 spans, the two lines joined', () => {
    expect(page.title).toBe(TITLE);
  });

  it('has one item per numbered section, a section with subsections as a menu', () => {
    expect(menuOf(page, 'root').entries.map(label)).toEqual([
      `i:${TITLE}`,
      expect.stringMatching(/^node:Full text \(~\d+ tokens\)$/),
      expect.stringMatching(/^node:Introduction \(~\d+ tokens\)$/),
      expect.stringMatching(/^node:1\. Introduction \(~\d+ tokens\)$/),
      'node:2. Messages',
      expect.stringMatching(/^node:3\. Security Considerations \(~\d+ tokens\)$/),
      // A heading on two lines is one title; this section is short enough to be an info line.
      'i:4. Keepers of the lamps and the people who taught them: The authors thank the keepers of the northern chain for their notes.',
    ]);
    expect(menuOf(page, '2-messages').entries.map(label)).toEqual([
      expect.stringMatching(/^node:2\. Messages \(/),
      expect.stringMatching(/^node:2\.1 Message types \(/),
      expect.stringMatching(/^node:2\.2 Timing \(/),
    ]);
  });

  it('keeps the front matter, before the first numbered section, as the introduction', () => {
    const intro = textOf(page, 'intro').lines;
    expect(intro).toContain('Signal Lamp Working Group                                     O. Tamsett');
    expect(intro).toContain('Status of this Memo');
    expect(intro.join('\n')).not.toContain('Lighthouses along a coast');
  });

  it('keeps the text between headings verbatim', () => {
    expect(textOf(page, '2-2-timing').lines).toEqual([
      '2. Messages > 2.2 Timing',
      '',
      '   Each flash lasts one second, and letters are three seconds apart.  A',
      '   keeper who misses a letter waits for the sender to repeat the whole',
      '   message at the next hour.',
    ]);
  });

  it('points the self-link ids at their sections', () => {
    expect(page.anchors['section-1']).toBe('1-introduction');
    expect(page.anchors['section-2']).toBe('2-messages');
    expect(page.anchors['section-2.1']).toBe('2-1-message-types');
    expect(page.anchors['section-2.2']).toBe('2-2-timing');
    // A numbered line in the body reused the id first; the section still owns it.
    expect(page.anchors['section-3']).toBe('3-security-considerations');
    // The section that became an info line is reached through the menu that shows it.
    expect(page.anchors['section-4']).toBe('root');
    // A page anchor names the section that page falls in.
    expect(page.anchors['page-3']).toBe('2-1-message-types');
  });

  it('leaves a numbered list that the converter marked as headings as text', () => {
    const types = textOf(page, '2-1-message-types').lines;
    expect(types).toContain('0   A plain message.');
    expect(types).toContain('    Repeat it twice, and ring the bell.');
    expect(types).toContain('3   A reply.  Send it back the way the request came.');
    expect(types).toContain('4   An acknowledgement that a reply arrived.');
    expect(Object.keys(page.nodes).filter((id) => /^[0-4]-(a|an)-/.test(id))).toEqual([]);
  });

  it('drops the page headers and footers, and the rules between pages', () => {
    const text = documents(page) + '\n' + textOf(page, 'full').lines.join('\n');
    expect(text).not.toContain('[Page');
    expect(text).not.toContain('Tamsett & Pardoe');
    expect(text).not.toMatch(/Memo 42 +Lamp Relay/);
    expect(Object.values(menuOf(page, 'root').entries).filter((e) => e.kind === 'link')).toEqual([]);
  });

  it('counts the page chrome as boilerplate, not content', () => {
    const s = page.stats;
    expect(s.codeTokens + s.boilerplateTokens + s.contentTokens).toBe(s.rawTokens);
    const bare = compileHtml(html.replace(/<span class="grey">.*?<\/span>/g, ''), { baseUrl: 'https://notes.example/memo42.html' });
    expect(bare.stats.contentTokens).toBe(s.contentTokens);
    expect(bare.stats.boilerplateTokens).toBeLessThan(s.boilerplateTokens);
  });

  it('reads a paragraph split by a page break as one paragraph', () => {
    const intro = textOf(page, '1-introduction').lines;
    const at = intro.indexOf('   miles of coast in well under an hour.  The chain works because of a');
    expect(intro[at + 1]).toBe('   single rule: a keeper never changes a message, even to correct it.');
  });

  it('separates paragraphs at a page break that ends a sentence', () => {
    const p = compileHtml(
      `<pre>   First page ends a paragraph.\n\n<span class="grey">Footer [Page 1]</span></pre>\n<hr class='noprint'/><pre class='newpage'><span class="grey">Header</span>\n\n   Second page starts another.\n\n   ${PAD}</pre>`,
      { baseUrl: 'https://notes.example/m' },
    );
    expect(textOf(p, 'intro').lines.slice(2, 5)).toEqual(['   First page ends a paragraph.', '', '   Second page starts another.']);
  });
});

describe('preformatted structure stays conservative', () => {
  const compile = (html: string): CompiledPage => compileHtml(html, { baseUrl: 'https://notes.example/m' });

  it('ignores heading and grey spans outside pre', () => {
    const p = compile(`<p><span class="h2">Not a heading</span> and <span class="grey">kept text</span>. ${PAD}</p>`);
    expect(Object.keys(p.nodes).sort()).toEqual(['intro', 'root']);
    expect(textOf(p, 'intro').lines.join(' ')).toContain('kept text');
  });

  it('needs a self-link for a section heading, and a whole line', () => {
    const p = compile(
      `<pre>${PAD}\n<span class="h2">1.  No self-link</span>\n${PAD}\nText <span class="h2"><a class="selflink" id="section-2" href="#section-2">2</a>.  Mid-line</span>\n${PAD}</pre>`,
    );
    expect(Object.keys(p.nodes).sort()).toEqual(['intro', 'root']);
  });

  it('keeps two ordinary pre blocks apart', () => {
    const p = compile(`<pre>first block</pre>\n<hr><pre>second block</pre><p>${PAD}</p>`);
    const lines = textOf(p, 'intro').lines;
    expect(lines).toContain('first block');
    expect(lines.indexOf('second block')).toBeGreaterThan(lines.indexOf('first block') + 1);
  });

  it('does not join pre blocks with anything but white space and rules between them', () => {
    const p = compile(`<pre>   page one, which runs</pre><p>A paragraph.</p><pre class='newpage'>   on here</pre><p>${PAD}</p>`);
    const text = textOf(p, 'intro').lines.join('\n');
    expect(text).toContain('page one, which runs\n\nA paragraph.\n\n   on here');
  });

  it('accepts appendix and dotted numbers in order', () => {
    const sec = (id: string, n: string, title: string): string =>
      `<span class="h2"><a class="selflink" id="${id}" href="#${id}">${n}</a>.  ${title}</span>\n\n   ${PAD}\n\n`;
    const p = compile(`<pre>${sec('section-1', '1', 'One')}${sec('section-2', '2', 'Two')}${sec('appendix-A', 'Appendix A', 'Extra')}</pre>`);
    expect(menuOf(p, 'root').entries.map(label)).toEqual([
      'i:notes.example',
      expect.stringMatching(/^node:Full text /),
      expect.stringMatching(/^node:1\. One /),
      expect.stringMatching(/^node:2\. Two /),
      expect.stringMatching(/^node:Appendix A\. Extra /),
    ]);
  });
});

describe('an id inside a heading', () => {
  it('names the heading’s section, not the one before it', () => {
    const long = `<p>${PAD}</p>`;
    const p = compileHtml(`<h2>A</h2>${long}<h2><a id="b"></a>B</h2>${long}`, { baseUrl: 'https://notes.example/m' });
    expect(p.anchors['b']).toBe('b');
  });
});
