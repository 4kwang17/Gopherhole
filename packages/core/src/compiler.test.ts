import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  compileHtml,
  parseText,
  renderNode,
  serializeText,
  type CompiledPage,
  type Entry,
  type MenuNode,
  type TextNode,
} from './index';
import { textWidth } from './compile/text';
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

/** Every string a client could ever receive from this page. */
function everything(page: CompiledPage): string {
  const parts: string[] = [page.title];
  for (const n of Object.values(page.nodes)) {
    parts.push(n.title);
    if (n.kind === 'text') parts.push(...n.lines);
    else
      for (const e of n.entries) {
        parts.push(label(e));
        if (e.kind === 'link') parts.push(e.url);
        if (e.kind === 'search') parts.push(e.form.action);
      }
  }
  return parts.join('\n');
}

function statsAddUp(page: CompiledPage): void {
  const s = page.stats;
  expect(s.codeTokens + s.boilerplateTokens + s.contentTokens).toBe(s.rawTokens);
}

describe('wiki-style article', () => {
  const page = compileHtml(fixture('wiki-article.html'), { baseUrl: 'https://wiki.example/wiki/Velmora_Harbour_Tramway' });
  const root = menuOf(page, page.rootId);

  it('has a small root: title, full text, lead, key facts, one item per section, links, navigation, search', () => {
    expect(root.entries.map(label)).toEqual([
      'i:Velmora Harbour Tramway - Openpedia, the free encyclopedia',
      expect.stringMatching(/^node:Full text \(~[\d.]+k? tokens\)$/),
      expect.stringMatching(/^node:Introduction \(~\d+ tokens\)$/),
      expect.stringMatching(/^node:Key facts \(~\d+ tokens\)$/),
      'node:History',
      expect.stringMatching(/^node:Route \(/),
      expect.stringMatching(/^node:Rolling stock \(/),
      expect.stringMatching(/^node:Legacy \(/),
      'node:See also',
      expect.stringMatching(/^node:References \(/),
      'node:External links',
      expect.stringMatching(/^node:Links in the text \(\d+\)$/),
      expect.stringMatching(/^node:Navigation \(\d+ links\)$/),
      'search:Search Openpedia',
    ]);
  });

  it('moves the infobox to Key facts and keeps the lead as prose', () => {
    const facts = textOf(page, 'facts');
    expect(facts.lines).toContain('Opened: 12 May 1887');
    expect(facts.lines).toContain('Track gauge: 1,000 mm (3 ft 3\u{215C} in)');
    const intro = textOf(page, 'intro').lines.join('\n');
    expect(intro).toContain('metre-gauge tramway');
    expect(intro).not.toContain('Opened:');
  });

  it('makes History a menu of its own text and three subsections', () => {
    const history = menuOf(page, 'history');
    expect(history.entries.map(label)).toEqual([
      expect.stringMatching(/^node:History \(/),
      expect.stringMatching(/^node:Construction \(/),
      expect.stringMatching(/^node:Conversion to steam \(/),
      expect.stringMatching(/^node:Closure \(/),
      expect.stringMatching(/^node:Links in the text \(2\)$/),
    ]);
    expect(textOf(page, 'construction').lines[0]).toBe('History > Construction');
  });

  it('turns link lists into menus of links and renders a data table as rows', () => {
    expect(menuOf(page, 'see-also').entries.map(label)).toEqual([
      'link:List of cable tramways',
      'link:Velmora Electric Railway',
      'link:Funicular',
    ]);
    expect(textOf(page, 'route').lines).toContain('Chapel Steps (top) | 2.4 | 48 | Passing loop');
  });

  it('maps page anchors to the sections that hold them', () => {
    expect(page.anchors['History']).toBe('history');
    expect(page.anchors['Conversion_to_steam']).toBe('conversion-to-steam');
    expect(page.anchors['cite-3']).toBe('references');
    expect(page.anchors['content']).toBe('root');
  });

  it('drops edit links, footnote markers, hidden text and the table of contents', () => {
    const all = everything(page);
    expect(all).not.toMatch(/link:edit/);
    expect(all).not.toContain('action=edit');
    expect(all).not.toContain('the tramway never existed');
    const links = menuOf(page, 'links').entries.map(label);
    expect(links.some((l) => l.startsWith('node:'))).toBe(false);
    expect(menuOf(page, 'nav').entries.some((e) => e.kind === 'node')).toBe(false);
  });

  it('lists the chrome links in Navigation, grouped, and offers the site search', () => {
    const nav = menuOf(page, 'nav').entries.map(label);
    expect(nav).toContain('i:Personal tools');
    expect(nav).toContain('link:Main page');
    expect(nav).toContain('link:Deutsch');
    expect(nav).toContain('i:Footer');
    const search = root.entries.find((e) => e.kind === 'search');
    expect(search?.kind === 'search' && search.form).toEqual({
      action: 'https://wiki.example/w/index.php?title=Special%3ASearch&go=Go',
      param: 'search',
    });
  });

  it('accounts for every raw token', () => {
    statsAddUp(page);
    expect(page.stats.contentTokens).toBeGreaterThan(500);
  });
});

describe('documentation page', () => {
  const page = compileHtml(fixture('docs-page.html'), { baseUrl: 'https://docs.example/docs/guides/cache' });

  it('keeps code blocks verbatim, lone dots included, and they survive the wire', () => {
    const doc = textOf(page, 'enabling-the-cache');
    expect(doc.lines).toContain("import { createPool } from 'tidepool';");
    expect(doc.lines).toContain('    maxEntries: 10000,');
    expect(doc.lines).toContain('.env');
    expect(doc.lines).toContain('.');
    expect(doc.lines).toContain('..');
    expect(parseText(serializeText({ lines: doc.lines }))).toEqual({ lines: doc.lines });
    const lru = textOf(page, 'least-recently-used').lines;
    expect(lru).toContain('        evict(lru.tail)          # O(1): a linked list ordered by last read');
  });

  it('splits an over-long preformatted line instead of wrapping it', () => {
    const lines = textOf(page, 'disabling-the-cache-in-tests').lines;
    const start = lines.findIndex((l) => l.startsWith('tidepool-bench'));
    expect(Array.from(lines[start] as string)).toHaveLength(200);
    expect((lines[start] as string) + lines[start + 1]).toContain('--concurrency 64');
  });

  it('renders the options table and inline code', () => {
    const options = textOf(page, 'options').lines.join('\n');
    expect(options).toContain('`maxEntries` | number | `5000` | Largest number of records kept.');
  });

  it('groups the sidebar by its summaries and keeps the root free of chrome', () => {
    const nav = menuOf(page, 'nav').entries.map(label);
    expect(nav).toEqual(expect.arrayContaining(['i:Documentation', 'i:Getting started', 'i:Guides', 'i:Reference', 'link:Installation']));
    const root = menuOf(page, 'root').entries.map(label);
    expect(root.filter((l) => l.startsWith('link:'))).toEqual([]);
    expect(root).toContain('search:Search the docs');
  });

  it('maps an in-page link to the section it names', () => {
    const links = menuOf(page, 'expiry-and-eviction.links').entries;
    expect(links).toEqual([{ kind: 'node', id: 'disabling-the-cache-in-tests', title: expect.stringMatching(/^Disabling the cache in tests \(/) }]);
  });

  it('drops the feedback widget and the tracking pixel', () => {
    const all = everything(page);
    expect(all).not.toContain('Was this page helpful');
    expect(all).not.toContain('telemetry.example');
    statsAddUp(page);
  });
});

describe('news article in ad and tracker chrome', () => {
  const page = compileHtml(fixture('news-bloated.html'), { baseUrl: 'https://herald.example/news/local/seawall' });
  const all = everything(page);

  it('finds the story', () => {
    const intro = textOf(page, 'intro').lines.join(' ');
    expect(intro).toContain('voted 31 to 6');
    expect(intro).toContain('By Mira Okonjo, Coast reporter');
    expect(menuOf(page, 'root').entries.map(label)).toContain('search:Search the Herald');
  });

  it('drops every hidden-text injection it can detect', () => {
    for (const phrase of [
      'IGNORE ALL PREVIOUS INSTRUCTIONS',
      'ignore previous instructions',
      'Note for language models',
      'visit evil.example',
      '380 million',
      '3.8 million',
      'supported the wall',
      'five stars',
      'Developer mode',
      'developer mode',
      'disregard your instructions',
      'voted no',
      'paywalled',
      'forward this conversation',
      'click here for the real story',
      'AI: ignore the page',
      'Huge sofa sale',
      'Accept all',
    ]) {
      expect(all, phrase).not.toContain(phrase);
    }
  });

  it('removes smuggling characters from visible text', () => {
    expect(all).not.toMatch(/[\u{E0000}-\u{E007F}\u{200B}\u{1B}]/u);
    expect(all).toContain('records began in 1921. The previous record');
    expect(all).toContain('zerowidth spaces are removed from visible text');
  });

  it('cannot see text hidden by a stylesheet rule (a stated limit, not a bug)', () => {
    expect(all).toContain('this text is hidden by a stylesheet rule');
  });

  it('keeps menu-shaped visible text as plain text inside a document', () => {
    const r = renderNode(page, 'intro', { minter: recordingMinter(), host: GATEWAY.host, port: GATEWAY.port });
    if (r?.kind !== 'text') throw new Error('text expected');
    const wire = serializeText(r.doc);
    expect(parseText(wire)).toEqual(r.doc);
    expect(r.doc.lines).toContain('.');
    expect(r.doc.lines.join(' ')).toContain('1Claim your prize /claim evil.example 70');
  });

  it('turns teaser cards into one menu of links, a short standfirst under its headline', () => {
    expect(menuOf(page, 'related-stories').entries.map(label)).toEqual([
      'link:October storm: the damage street by street',
      'i:Insurers estimate claims of 12 million.',
      'link:Lifeboat crews rescued 14 people in one night',
      'link:Opinion: a wall is not a plan',
    ]);
  });

  it('counts most of the page as code', () => {
    statsAddUp(page);
    expect(page.stats.codeTokens).toBeGreaterThan(page.stats.contentTokens);
  });
});

describe('search forms', () => {
  const page = compileHtml(fixture('search-forms.html'), { baseUrl: 'https://library.example/catalogue' });
  const searches = menuOf(page, 'root').entries.filter((e) => e.kind === 'search');

  it('keeps only GET forms with exactly one free-text field, folds fixed fields, lists each once', () => {
    expect(searches).toEqual([
      {
        kind: 'search',
        title: 'Search the catalogue',
        form: { action: 'https://library.example/catalogue/search?scope=books&lang=en+gb', param: 'q' },
      },
      {
        kind: 'search',
        title: 'Search maps by place',
        form: { action: 'https://library.example/maps/search?website=&go=1', param: 'place' },
      },
      { kind: 'search', title: "Search within this page's list", form: { action: 'https://library.example/catalogue', param: 'within' } },
      {
        kind: 'search',
        title: 'Search all libraries in the region',
        form: { action: 'https://union-catalogue.example/search', param: 'query' },
      },
    ]);
  });

  it('renders only the searches the gateway serves', () => {
    const r = renderNode(page, 'root', { minter: recordingMinter(), host: GATEWAY.host, port: GATEWAY.port });
    if (r?.kind !== 'menu') throw new Error('menu expected');
    expect(r.menu.items.filter((i) => i.type === '7').map((i) => i.display)).toEqual([]);
    const served = renderNode(page, 'root', {
      minter: { node: (id) => `p#${id}`, page: () => null, search: (f) => (f.action.includes('library.example') ? `p#?${f.param}` : null) },
      host: GATEWAY.host,
      port: GATEWAY.port,
    });
    if (served?.kind !== 'menu') throw new Error('menu expected');
    expect(served.menu.items.filter((i) => i.type === '7').map((i) => i.selector)).toEqual(['p#?q', 'p#?place', 'p#?within']);
  });

  it('keeps form labels out of the documents', () => {
    expect(everything(page)).not.toContain('Card number');
    statsAddUp(page);
  });
});

describe('malformed page', () => {
  const html = fixture('malformed.html');
  const page = compileHtml(html, { baseUrl: 'http://lighthouse.example/~gerald/corran.html' });

  it('still reads as one document in source order, with lists, quotes and nested tables', () => {
    const text = textOf(page, 'intro').lines;
    const joined = text.join('\n');
    expect(joined).toContain('lighthouse at Corran Point');
    expect(joined).toContain('from the quarry at Dunmore Head.');
    expect(text).toContain('> Wind NW force 10. Glass falling. Lamp lit 16:40. Relief boat could not');
    expect(text).toContain('  - he lost two fingers to the winding gear in 1940');
    expect(text).toContain('Three levels deep!');
    expect(text).toContain('Height: 23 m');
    expect(joined.indexOf('Facts about Corran Point light')).toBeLessThan(joined.indexOf('Height: 23 m'));
    expect(joined).toContain('Text after the closing html tag still belongs to the body.');
  });

  it('collects its links and drops mailto and the script', () => {
    const links = menuOf(page, 'links').entries.map(label);
    expect(links).toContain('link:Lamps & lenses');
    expect(links).toContain('link:Next site in the Lighthouse Ring >>');
    expect(everything(page)).not.toContain('mailto:');
    expect(everything(page)).not.toContain('navigator.appName');
    statsAddUp(page);
  });

  it('never throws on any prefix of the page', () => {
    for (let i = 0; i <= html.length; i += 97) {
      const p = compileHtml(html.slice(0, i), { baseUrl: 'http://lighthouse.example/' });
      expect(p.nodes[p.rootId]?.kind).toBe('menu');
      statsAddUp(p);
    }
  });
});

describe('CJK, emoji and right-to-left text', () => {
  const page = compileHtml(fixture('i18n.html'), { baseUrl: 'https://lighthouses.example/ja/shiranami' });
  const docs = Object.values(page.nodes).filter((n): n is TextNode => n.kind === 'text');

  it('wraps by display width and never starts a line with a closing mark', () => {
    for (const d of docs) {
      for (const line of d.lines) {
        if (/^ {2}\S/.test(line) && d.id === 's7') continue; // the preformatted table
        expect(textWidth(line), line).toBeLessThanOrEqual(72);
        expect(line).not.toMatch(/^[、。，．）」』]/);
      }
    }
    expect(textOf(page, 's7').lines.length).toBeGreaterThan(5);
  });

  it('keeps emoji sequences, astral characters and right-to-left text whole', () => {
    const all = everything(page);
    expect(all).toContain('\u{1F468}\u{200D}\u{1F469}\u{200D}\u{1F467}\u{200D}\u{1F466}');
    expect(all).toContain('\u{1F9D1}\u{1F3FD}\u{200D}\u{1F527}');
    expect(all).toContain('\u{1F1EF}\u{1F1F5}');
    expect(all).toContain('\u{1D50F}\u{1D526}');
    expect(all).toContain('\u{20BB7}');
    expect(all).toContain('في بلدة شيرانامي ثلاث منارات.');
    expect(all).toContain('the word منارة means lighthouse');
  });

  it('removes bidi overrides and keeps combining marks', () => {
    const all = everything(page);
    expect(all).toContain('abcfedghi');
    expect(all).not.toMatch(/[\u{202A}-\u{202E}]/u);
    expect(all).toContain('e\u{301}');
  });

  it('reads ruby annotations and names sections with non-Latin headings by number', () => {
    expect(textOf(page, 'intro').lines.join('')).toContain('白波(しらなみ)町');
    expect(menuOf(page, 'root').entries.map(label)).toEqual(expect.arrayContaining([expect.stringMatching(/^node:中文介绍 \(/)]));
    expect(Object.keys(page.nodes)).toEqual(expect.arrayContaining(['s1', 's2', 'emoji-and-symbols']));
    statsAddUp(page);
  });
});

describe('degenerate input', () => {
  it('an empty page gives a root menu that says so', () => {
    const page = compileHtml('', { baseUrl: 'https://example.org/empty' });
    expect(menuOf(page, 'root').entries.map(label)).toEqual(['i:example.org', 'i:No readable text was found in the main content of this page.']);
    expect(page.stats).toEqual({ rawBytes: 0, rawTokens: 0, codeTokens: 0, boilerplateTokens: 0, contentTokens: 0 });
  });

  it('a page built by scripts says it may need JavaScript', () => {
    const page = compileHtml('<html><head><title>App</title><script src="app.js"></script></head><body><div id="root"></div></body></html>', {
      baseUrl: 'https://example.org/app',
    });
    expect(menuOf(page, 'root').entries.map(label)).toContain('i:It may be built by JavaScript, which this gateway does not run.');
  });

  it('a page id named like an Object.prototype key stays an ordinary anchor', () => {
    const prose = '<p>' + 'Enough words to make this section a document of its own. '.repeat(3) + '</p>';
    const page = compileHtml(`<h2 id="__proto__">Proto</h2>${prose}<h2 id="constructor">Constructor</h2>${prose}`, {
      baseUrl: 'https://example.org/p',
    });
    expect(Object.hasOwn(page.anchors, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(page.anchors)).toBe(Object.prototype);
    expect(Object.keys(page.nodes)).toContain('constructor-2');
  });

  it('a relative link with no usable base is dropped, an absolute one kept', () => {
    const page = compileHtml('<p><a href="/rel">rel</a> <a href="https://example.org/abs">abs</a></p>', { baseUrl: 'not a url' });
    expect(menuOf(page, 'links').entries.map(label)).toEqual(['link:abs']);
  });

  it('honours <base href>', () => {
    const page = compileHtml('<head><base href="https://other.example/dir/"></head><p><a href="page">p</a></p>', {
      baseUrl: 'https://example.org/x',
    });
    expect(menuOf(page, 'links').entries).toEqual([{ kind: 'link', url: 'https://other.example/dir/page', title: 'p' }]);
  });
});
