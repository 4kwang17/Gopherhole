/**
 * Example tests for the rules that shape index pages (front pages, section pages,
 * search results): linked headings, links at the end of headings, near-empty
 * documents, the "Full text" node and the spacing of inline chips.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileHtml, renderNode, type CompiledPage, type Entry, type MenuNode, type TextNode } from './index';
import { GATEWAY, recordingMinter } from './test-helpers';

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

/** Body lines of a text node: everything after its heading and the blank line under it. */
function bodyLines(n: TextNode): string[] {
  const blank = n.lines.indexOf('');
  return blank < 0 ? [] : n.lines.slice(blank + 1);
}

const SIZED = /^node:.+ \(~[\d.]+k? tokens\)$/;

describe('front page: teasers, strands and the full text', () => {
  const page = compileHtml(fixture('front-page.html'), { baseUrl: 'https://example.org/' });
  const root = menuOf(page, 'root');

  it('lays out the root menu', () => {
    expect(root.entries.map(label)).toEqual([
      'i:The Marrowby Gazette: front page',
      expect.stringMatching(/^node:Full text \(~\d+ tokens\)$/),
      expect.stringMatching(/^node:Introduction \(~\d+ tokens\)$/),
      'link:Winter ferry timetable cuts the last crossing to 9pm',
      'node:Town',
      'node:Sport',
      'i:Weather: Showers clearing by noon, 9°C',
      'link:Full forecast',
      expect.stringMatching(SIZED),
      'node:In brief',
      'node:Links in the text (1)',
      expect.stringMatching(/^node:Navigation \(\d+ links\)$/),
      'search:Search',
    ]);
  });

  describe('a heading that is a link to another page', () => {
    it('becomes that link, titled with the heading, in place of a text document', () => {
      expect(root.entries).toContainEqual({
        kind: 'link',
        url: 'https://example.org/town/ferry-timetable',
        title: 'Winter ferry timetable cuts the last crossing to 9pm',
      });
      expect(Object.keys(page.nodes).filter((id) => id.startsWith('winter-ferry'))).toEqual([]);
    });

    it('keeps the teaser text in the enclosing text document, under the headline', () => {
      const intro = textOf(page, 'intro').lines;
      const at = intro.indexOf('## Winter ferry timetable cuts the last crossing to 9pm');
      expect(at).toBeGreaterThan(0);
      expect(intro.slice(at).join(' ')).toContain('The operator says fewer than a dozen passengers used the late boat');
    });

    it('works for both card shapes, <h3><a> and <a><h3>', () => {
      expect(menuOf(page, 'town').entries).toEqual([
        expect.objectContaining({ kind: 'node', id: 'town.text' }),
        { kind: 'link', url: 'https://example.org/town/bakery-extension', title: 'Bakery on Cobble Row wins approval for a rear extension' },
        { kind: 'link', url: 'https://example.org/town/clock-tower', title: 'The clock tower is ten minutes slow, and has been since June' },
        { kind: 'link', url: 'https://example.org/town', title: 'All Town stories' },
      ]);
      const text = textOf(page, 'town.text').lines;
      expect(text).toContain('### Bakery on Cobble Row wins approval for a rear extension');
      expect(text).toContain('### The clock tower is ten minutes slow, and has been since June');
      expect(text).toContain('A replacement part has to be cast by hand.');
      // The card link is not listed a second time under "Links in the text".
      expect(page.nodes['town.links']).toBeUndefined();
    });

    it('puts a teaser text that says almost nothing under its headline as an info line', () => {
      expect(menuOf(page, 'sport').entries.map(label)).toEqual([
        'link:A fourteen-year-old wins the Marrowby Open on tie-break',
        'i:Short.',
        'link:All Sport stories',
      ]);
      expect(page.nodes['sport.text']).toBeUndefined();
    });

    it('stays a text document when the section is long', () => {
      const long = '<p>' + 'A long paragraph of reporting that goes on and on. '.repeat(20) + '</p>';
      const p = compileHtml(`<h1>T</h1><p>Lead.</p><h2><a href="/story">A story</a></h2>${long}<h2>Other</h2>${long}`, {
        baseUrl: 'https://example.org/',
      });
      expect(menuOf(p, 'root').entries.map(label)).toContain('node:A story (~260 tokens)');
      expect(menuOf(p, 'links').entries).toContainEqual({ kind: 'link', url: 'https://example.org/story', title: 'A story' });
    });

    it('ignores a heading that links to an anchor on the same page: that is a permalink', () => {
      const p = compileHtml('<h2><a href="#intro-x">Background</a></h2><p>Short.</p>', { baseUrl: 'https://example.org/a' });
      expect(menuOf(p, 'root').entries.filter((e) => e.kind === 'link')).toEqual([]);
    });

    it('does not take a heading that only mentions a link', () => {
      const p = compileHtml('<h2>Results of the <a href="/vote">council vote</a> on Tuesday</h2><p>Text.</p>', { baseUrl: 'https://example.org/a' });
      expect(menuOf(p, 'root').entries.map(label)).toContain('i:Results of the council vote on Tuesday: Text.');
    });
  });

  describe('a link at the end of a heading', () => {
    it('is not part of the title or the node id', () => {
      expect(menuOf(page, 'town').title).toBe('Town');
      expect(menuOf(page, 'sport').title).toBe('Sport');
      expect(Object.keys(page.nodes).filter((id) => id.includes('stories'))).toEqual([]);
      expect(page.anchors['strand-town']).toBe('town');
    });

    it('becomes an ordinary link entry of its section', () => {
      expect(menuOf(page, 'town').entries.map(label)).toContain('link:All Town stories');
    });

    it('never empties the title: of a heading made of two links, the first is the headline', () => {
      const p = compileHtml('<h2><a href="/x">Headline</a> <a href="/y">More</a></h2><p>' + 'Words. '.repeat(30) + '</p>', {
        baseUrl: 'https://example.org/a',
      });
      expect(menuOf(p, 'root').entries.map(label)).toContain('link:Headline');
      expect(menuOf(p, 'links').entries.map(label)).toEqual(['link:More']);
    });
  });

  describe('a near-empty document', () => {
    it('becomes an info line in its parent menu, followed by its links', () => {
      expect(Object.keys(page.nodes).filter((id) => id.startsWith('weather'))).toEqual([]);
      const labels = root.entries.map(label);
      expect(labels.indexOf('link:Full forecast')).toBe(labels.indexOf('i:Weather: Showers clearing by noon, 9°C') + 1);
      // An anchor to the section leads to the menu that shows it.
      expect(page.anchors['strand-weather']).toBe('root');
    });

    it('is measured in columns, so a short line of CJK text can still be a document', () => {
      const p = compileHtml(`<h2>A</h2><p>${'灯台'.repeat(20)}</p><h2>B</h2><p>${'Lighthouses. '.repeat(10)}</p>`, {
        baseUrl: 'https://example.org/a',
      });
      expect(menuOf(p, 'root').entries.map(label)).toContainEqual(expect.stringMatching(/^node:A \(/));
    });

    it('a page whose whole text is one short line shows it on the root menu', () => {
      const p = compileHtml('<title>Gone</title><p>This page has moved.</p>', { baseUrl: 'https://example.org/a' });
      expect(menuOf(p, 'root').entries.map(label)).toEqual(['i:Gone', 'i:This page has moved.']);
    });
  });

  describe('the full text', () => {
    const full = textOf(page, 'full');

    it('holds the whole page in reading order, sections marked by depth', () => {
      const marks = [
        '## Winter ferry timetable cuts the last crossing to 9pm',
        '## Town',
        '### Bakery on Cobble Row wins approval for a rear extension',
        '### The clock tower is ten minutes slow, and has been since June',
        '## Sport',
        '## Weather',
        'Showers clearing by noon, 9°C',
        '## The long read',
        '## In brief',
        '### Library hours',
        '### Lost dog found',
      ].map((m) => full.lines.indexOf(m));
      expect(marks.every((at) => at > 0)).toBe(true);
      expect([...marks].sort((a, b) => a - b)).toEqual(marks);
    });

    it('contains the body of every other text document', () => {
      for (const n of Object.values(page.nodes)) {
        if (n.kind !== 'text' || n.id === 'full') continue;
        for (const line of bodyLines(n)) if (line !== '') expect(full.lines).toContain(line);
      }
    });

    it('is offered once, from the root, and no anchor points at it', () => {
      const referrers = Object.values(page.nodes).filter((n) => n.kind === 'menu' && n.entries.some((e) => e.kind === 'node' && e.id === 'full'));
      expect(referrers.map((n) => n.id)).toEqual(['root']);
      expect(Object.values(page.anchors)).not.toContain('full');
    });

    it('is only made when the page has more than one text document', () => {
      const one = compileHtml('<h1>T</h1><p>' + 'Only one document of text on this page. '.repeat(4) + '</p>', { baseUrl: 'https://example.org/a' });
      expect(Object.keys(one.nodes).sort()).toEqual(['intro', 'root']);
    });

    it('does not take the place of a section called "Full text"', () => {
      const long = '<p>' + 'Enough text to be a document of its own. '.repeat(3) + '</p>';
      const p = compileHtml(`<h2>Full</h2>${long}<h2>Other</h2>${long}`, { baseUrl: 'https://example.org/a' });
      expect(textOf(p, 'full').title).toBe('Full text');
      expect(textOf(p, 'full-2').title).toBe('Full');
    });
  });

  it('keeps the byline items apart', () => {
    expect(textOf(page, 'intro').lines).toContain('By Oriel Tamsett Town reporter Friday 20 November 2026');
  });
});

describe('search results page', () => {
  const page = compileHtml(fixture('search-results.html'), { baseUrl: 'https://example.org/search?q=harbour&order=best' });
  const root = menuOf(page, 'root');

  it('lists every result as a link to it, the snippets in the page text', () => {
    expect(root.entries.map(label)).toEqual([
      'i:Search results for “harbour” | The Marrowby Gazette',
      expect.stringMatching(/^node:Page text \(~\d+ tokens\)$/),
      'link:Harbour dredging put back to December',
      'link:The long read: the cannery › The quay',
      'link:Gig rowers race the length of the harbour for charity',
      'node:Links in the text (1)',
      expect.stringMatching(/^node:Navigation \(\d+ links\)$/),
      'search:Search terms',
    ]);
    const text = textOf(page, 'intro').lines.join('\n');
    expect(text).toContain('## Gig rowers race the length of the harbour for charity');
    expect(text).toContain('eleven crews in six-oared gigs');
    // A list of results is laid out as blocks, not as a numbered list.
    expect(text).not.toMatch(/^1\. /m);
    expect(page.nodes['full']).toBeUndefined();
  });

  it('serves the results as type 1 items and the form as type 7, so a search leads straight to pages', () => {
    const r = renderNode(page, 'root', { minter: recordingMinter(), host: GATEWAY.host, port: GATEWAY.port });
    if (r?.kind !== 'menu') throw new Error('menu expected');
    expect(r.menu.items.filter((i) => i.type === '1').map((i) => i.display)).toEqual(
      expect.arrayContaining([
        'Harbour dredging put back to December',
        'The long read: the cannery › The quay',
        'Gig rowers race the length of the harbour for charity',
      ]),
    );
    expect(r.menu.items.filter((i) => i.type === '7').map((i) => i.display)).toEqual(['Search terms']);
    expect(r.menu.items.filter((i) => i.type === '0').map((i) => i.display)).toEqual([expect.stringMatching(/^Page text /)]);
  });
});

describe('inline chips', () => {
  /** The text a fragment of inline HTML reads as, padded so it stays a document. */
  const read = (inline: string): string => {
    const pad = '<p>' + 'A sentence that keeps this page a document. '.repeat(3) + '</p>';
    const p = compileHtml(`<p>${inline}</p>${pad}`, { baseUrl: 'https://example.org/a' });
    return bodyLines(textOf(p, 'intro'))[0] ?? '';
  };

  it.each([
    ['spans with classes', '<span class="a">By Ann Lee</span><span class="b">Staff writer</span>', 'By Ann Lee Staff writer'],
    ['a time element', '<span class="who">Ann Lee</span><time datetime="2026-01-01">1 January</time>', 'Ann Lee 1 January'],
    ['links', '<a href="/a">One</a><a href="/b">Two</a>', 'One Two'],
    ['a chip inside a link', '<a href="/a"><span class="x">Ann</span></a><span class="y">Lee</span>', 'Ann Lee'],
    ['an empty icon between two chips', '<a href="/a">X</a><span class="icon"></span><a href="/b">Y</a>', 'X Y'],
  ])('keeps apart %s', (_name, inline, expected) => {
    expect(read(inline)).toBe(expected);
  });

  it.each([
    ['subscripts', 'H<sub>2</sub>O', 'H2O'],
    ['b and i', '<b>bold</b><i>italic</i>', 'bolditalic'],
    ['em and strong', '<em>x</em><strong>y</strong>', 'xy'],
    ['spans without a class', '<span>plain</span><span>spans</span>', 'plainspans'],
    ['a chip followed by punctuation', '<a href="/a">One</a><span class="x">, and two</span>', 'One, and two'],
    ['chips that already have a space', '<a href="/a">One</a> <a href="/b">Two</a>', 'One Two'],
    ['highlighted inline code', '<code><span class="k">const</span><span class="n">x</span></code>', '`constx`'],
    ['footnote markers', '<sup class="ref"><a href="#n1">[1]</a></sup><sup class="ref"><a href="#n2">[2]</a></sup>', '[1][2]'],
  ])('leaves alone %s', (_name, inline, expected) => {
    expect(read(inline)).toBe(expected);
  });

  it('leaves highlighted code blocks alone', () => {
    const p = compileHtml('<pre><span class="k">let</span><span class="n">y</span> = 1</pre>' + '<p>' + 'Padding text. '.repeat(10) + '</p>', {
      baseUrl: 'https://example.org/a',
    });
    expect(textOf(p, 'intro').lines).toContain('lety = 1');
  });
});
