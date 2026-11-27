import { describe, expect, it } from 'vitest';
import {
  formatSelector,
  pageFromUrl,
  pageUrl,
  parseSelector,
  searchPage,
  selectorForSearch,
  selectorForUrl,
  type SiteTable,
  type ValidSelector,
} from './selectors';
import { createShortIdTable, fitSelector, shortIdFor } from './short-ids';

const sites: SiteTable = {
  remote: new Set(['en.wikipedia.org', 'docs.python.org']),
  local: new Set(['demo']),
};

const parse = (s: string) => parseSelector(s, sites);
const page = (host: string, pathAndQuery: string, local = false) => ({ host, local, pathAndQuery });

describe('parseSelector', () => {
  it('reads the root and the about document, with continuations', () => {
    expect(parse('')).toEqual({ kind: 'root', offset: 0 });
    expect(parse('/')).toEqual({ kind: 'root', offset: 0 });
    expect(parse('@12')).toEqual({ kind: 'root', offset: 12 });
    expect(parse('about')).toEqual({ kind: 'about', offset: 0 });
    expect(parse('/about')).toEqual({ kind: 'about', offset: 0 });
    expect(parse('about@3')).toEqual({ kind: 'about', offset: 3 });
  });

  it('reads the example from api.md', () => {
    expect(parse('en.wikipedia.org/wiki/Gopher_(protocol)')).toEqual({
      kind: 'page',
      page: page('en.wikipedia.org', '/wiki/Gopher_(protocol)'),
      target: { kind: 'root' },
    });
  });

  it('tolerates a leading slash and an upper-case host', () => {
    const expected = parse('en.wikipedia.org/wiki/A');
    expect(parse('/en.wikipedia.org/wiki/A')).toEqual(expected);
    expect(parse('EN.Wikipedia.ORG/wiki/A')).toEqual(expected);
  });

  it('reads nodes, continuations, anchors and search targets', () => {
    expect(parse('docs.python.org/3/#s2')).toMatchObject({ target: { kind: 'node', id: 's2', offset: 0 } });
    expect(parse('docs.python.org/3/#s2@40')).toMatchObject({ target: { kind: 'node', id: 's2', offset: 40 } });
    expect(parse('docs.python.org/3/#:History')).toMatchObject({ target: { kind: 'anchor', anchor: 'History' } });
    expect(parse('docs.python.org/3/#?q')).toMatchObject({ target: { kind: 'search', param: 'q' } });
    expect(parse('docs.python.org/3/#?')).toEqual({ kind: 'invalid', reason: 'malformed' });
  });

  it('reads a pasted URL fragment as an anchor', () => {
    expect(parse('en.wikipedia.org/wiki/Gopher_(protocol)#History')).toMatchObject({
      target: { kind: 'anchor', anchor: 'History' },
    });
  });

  it('reads local sites, short ids and external links', () => {
    expect(parse('demo/news?id=3')).toEqual({
      kind: 'page',
      page: page('demo', '/news?id=3', true),
      target: { kind: 'root' },
    });
    expect(parse('~0123456789abcdef')).toEqual({ kind: 'short', id: '0123456789abcdef' });
    expect(parse('URL:https://example.com/')).toEqual({ kind: 'external', url: 'https://example.com/' });
  });

  it('refuses hosts that are not served, however they are dressed up', () => {
    for (const s of [
      'example.com/',
      'en.wikipedia.org.evil.com/',
      'en.wikipedia.org@evil.com/',
      'en.wikipedia.org:8443/wiki/A',
      'en.wikipedia.org:443/wiki/A',
      'en.wikipedia.org%2F@evil.com',
      'en.wikipedia.org./wiki/A',
      'user@en.wikipedia.org/',
      '127.0.0.1/',
      '[::1]/',
      'localhost/',
      'gopher.test/',
    ]) {
      expect(parse(s), s).toMatchObject({ kind: 'invalid' });
    }
  });

  it('keeps a doubled slash in the path rather than reading it as a new host', () => {
    const parsed = parse('en.wikipedia.org//evil.com/x');
    expect(parsed).toMatchObject({ kind: 'page', page: { host: 'en.wikipedia.org', pathAndQuery: '//evil.com/x' } });
    if (parsed.kind === 'page') expect(new URL(pageUrl(parsed.page)).hostname).toBe('en.wikipedia.org');
  });

  it('reads a backslash after the host as a path separator, as the URL parser does', () => {
    const parsed = parse('en.wikipedia.org\\@evil.com/');
    expect(parsed).toMatchObject({ kind: 'page', page: { host: 'en.wikipedia.org', pathAndQuery: '/@evil.com/' } });
    if (parsed.kind === 'page') expect(new URL(pageUrl(parsed.page)).hostname).toBe('en.wikipedia.org');
  });

  it('refuses TAB, CR, LF and NUL, and over-long input', () => {
    expect(parse('en.wikipedia.org/a\tb')).toEqual({ kind: 'invalid', reason: 'malformed' });
    expect(parse('en.wikipedia.org/a\r\nb')).toEqual({ kind: 'invalid', reason: 'malformed' });
    expect(parse('en.wikipedia.org/a\0')).toEqual({ kind: 'invalid', reason: 'malformed' });
    expect(parse(`en.wikipedia.org/${'a'.repeat(9000)}`)).toEqual({ kind: 'invalid', reason: 'too-long' });
  });

  it('normalizes paths and queries the way the URL parser does', () => {
    expect(parse('en.wikipedia.org/wiki/../w/x y')).toMatchObject({ page: { pathAndQuery: '/w/x%20y' } });
    expect(parse('en.wikipedia.org?q=1')).toMatchObject({ page: { pathAndQuery: '/?q=1' } });
    expect(parse('en.wikipedia.org/wiki/Café')).toMatchObject({ page: { pathAndQuery: '/wiki/Caf%C3%A9' } });
  });
});

describe('formatSelector', () => {
  it('writes canonical forms that parse back', () => {
    const cases: ValidSelector[] = [
      { kind: 'root', offset: 0 },
      { kind: 'root', offset: 7 },
      { kind: 'about', offset: 0 },
      { kind: 'about', offset: 2 },
      { kind: 'page', page: page('en.wikipedia.org', '/'), target: { kind: 'root' } },
      { kind: 'page', page: page('en.wikipedia.org', '/?q=1'), target: { kind: 'root' } },
      { kind: 'page', page: page('en.wikipedia.org', '/wiki/A'), target: { kind: 'node', id: 's1', offset: 3 } },
      { kind: 'page', page: page('en.wikipedia.org', '/wiki/A'), target: { kind: 'anchor', anchor: 'Hist%C3%B6ry' } },
      { kind: 'page', page: page('en.wikipedia.org', '/w/index.php'), target: { kind: 'search', param: 'search term#@' } },
      { kind: 'page', page: page('demo', '/', true), target: { kind: 'root' } },
    ];
    for (const c of cases) expect(parse(formatSelector(c))).toEqual(c);
    expect(formatSelector(cases[4] as ValidSelector)).toBe('en.wikipedia.org');
    expect(formatSelector(cases[6] as ValidSelector)).toBe('en.wikipedia.org/wiki/A#s1@3');
  });
});

describe('URLs to selectors', () => {
  it('maps served URLs, upgrading http and turning a fragment into an anchor', () => {
    expect(selectorForUrl('https://en.wikipedia.org/wiki/Gopher_(protocol)', sites)).toBe('en.wikipedia.org/wiki/Gopher_(protocol)');
    expect(selectorForUrl('http://en.wikipedia.org/wiki/A', sites)).toBe('en.wikipedia.org/wiki/A');
    expect(selectorForUrl('https://en.wikipedia.org/wiki/A#History', sites)).toBe('en.wikipedia.org/wiki/A#:History');
    expect(selectorForUrl('https://EN.WIKIPEDIA.ORG/', sites)).toBe('en.wikipedia.org');
    expect(selectorForUrl('https://demo/a', sites)).toBe('demo/a');
  });

  it('refuses other hosts, schemes, ports and credentials', () => {
    for (const u of [
      'https://example.com/',
      'ftp://en.wikipedia.org/',
      'javascript:alert(1)',
      'https://en.wikipedia.org:8443/',
      'https://user:pw@en.wikipedia.org/',
      'https://en.wikipedia.org.evil.com/',
      'not a url',
    ]) {
      expect(selectorForUrl(u, sites), u).toBeNull();
    }
    expect(pageFromUrl('https://en.wikipedia.org:443/x', sites)).not.toBeNull(); // default port, normalized away
  });

  it('mints search targets only for served actions', () => {
    expect(selectorForSearch('https://en.wikipedia.org/w/index.php?title=Special%3ASearch', 'search', sites)).toBe(
      'en.wikipedia.org/w/index.php?title=Special%3ASearch#?search',
    );
    expect(selectorForSearch('https://example.com/search', 'q', sites)).toBeNull();
    expect(selectorForSearch('https://en.wikipedia.org/w', '', sites)).toBeNull();
  });

  it('appends the encoded search string to the query', () => {
    expect(searchPage(page('en.wikipedia.org', '/w/index.php'), 'search', 'gopher & web')).toEqual(
      page('en.wikipedia.org', '/w/index.php?search=gopher+%26+web'),
    );
    expect(searchPage(page('en.wikipedia.org', '/w/index.php?title=S'), 'q', 'a=b#c')).toEqual(
      page('en.wikipedia.org', '/w/index.php?title=S&q=a%3Db%23c'),
    );
  });
});

describe('short ids', () => {
  it('leaves short selectors alone and shortens long ones stably', () => {
    const table = createShortIdTable(10);
    expect(fitSelector('en.wikipedia.org/wiki/A', table)).toBe('en.wikipedia.org/wiki/A');
    const long = `en.wikipedia.org/wiki/${'x'.repeat(300)}`;
    const id = fitSelector(long, table);
    expect(id).toBe(`~${shortIdFor(long)}`);
    expect(fitSelector(long, table)).toBe(id);
    expect(table.lookup(id.slice(1))).toBe(long);
    expect(table.size).toBe(1);
  });

  it('forgets the least recently used id when full, and the id comes back the same', () => {
    const table = createShortIdTable(2);
    const a = table.register('a'.repeat(300));
    const b = table.register('b'.repeat(300));
    table.lookup(a); // a is now the most recent
    table.register('c'.repeat(300));
    expect(table.lookup(b)).toBeUndefined();
    expect(table.lookup(a)).toBe('a'.repeat(300));
    expect(table.register('b'.repeat(300))).toBe(b);
  });
});
