import { describe, expect, it } from 'vitest';
import { demoSite } from './index';
import { TOPICS, topicHref } from './content/site';
import { findAll, parseStrict, visibleText } from './testing/html-check';

function results(pathAndQuery: string): string[] {
  const { status, html } = demoSite.fetch(pathAndQuery);
  expect(status).toBe(200);
  expect(parseStrict(html).errors).toEqual([]);
  return [...html.matchAll(/<h2 class="search-result__title"><a href="([^"]+)"/g)].map((m) =>
    new URL((m[1] ?? '').replace(/&amp;/g, '&'), 'https://demo/search').pathname,
  );
}

describe('search', () => {
  it('finds the regatta report first for "regatta"', () => {
    expect(results('/search?q=regatta')[0]).toBe('/sport/lantern-cup-regatta');
  });

  it('finds only the letters page for "harbourmaster"', () => {
    expect(results('/search?sort=relevance&q=harbourmaster')).toEqual(['/life/letters-to-the-editor']);
  });

  it('finds the archive report for "pier", first', () => {
    expect(results('/search?sort=relevance&q=pier')[0]).toBe('/archive/1974-pier-storm');
  });

  it('requires every term and ignores case', () => {
    const both = results('/search?q=Swing+BRIDGE');
    expect(both[0]).toBe('/news/swing-bridge-reopens');
    expect(results('/search?q=swing%20bridge%20xyzzy')).toEqual([]);
  });

  it('matches word prefixes for longer terms', () => {
    expect(results('/search?q=lantern')).toContain('/life/lantern-night');
    expect(results('/search?q=lanterns')).toContain('/life/lantern-night');
  });

  it('links Town Guide results to the subsection', () => {
    const { html } = demoSite.fetch('/search?q=lighthouse+nautical');
    expect(html).toContain('href="guide#lighthouse"');
  });

  it('sorts by date when asked', () => {
    const newest = results('/search?q=bridge&sort=newest');
    expect(newest.length).toBeGreaterThan(2);
    const html = demoSite.fetch('/search?q=bridge&sort=newest').html;
    const dates = [...html.matchAll(/<p class="search-result__meta">[^<]*· ([^<]+)<\/p>/g)].map((m) => Date.parse(m[1] ?? ''));
    expect(dates).toEqual([...dates].sort((a, b) => b - a));
  });

  it('says so when nothing matches', () => {
    expect(results('/search?q=xyzzy')).toEqual([]);
    expect(visibleText(parseStrict(demoSite.fetch('/search?q=xyzzy').html).root)).toContain('No results for “xyzzy”');
  });

  it.each(['/search', '/search?', '/search?q=', '/search?q=%20%20', '/search?q=the+of'])('%s shows the empty prompt', (path) => {
    const text = visibleText(parseStrict(demoSite.fetch(path).html).root);
    expect(results(path)).toEqual([]);
    expect(text.includes('Type a word or two') || text.includes('No results')).toBe(true);
  });

  it('every topic link returns at least one result', () => {
    for (const topic of TOPICS) expect(results(topicHref(topic)).length, topic).toBeGreaterThan(0);
  });

  it('ignores unknown parameters and the hidden sort field', () => {
    expect(results('/search?sort=relevance&q=pier&utm=x')).toEqual(results('/search?q=pier'));
  });
});

const HOSTILE = [
  '<script>alert(1)</script>',
  '"><img src=x onerror=alert(1)>',
  "'><svg onload=alert(1)>",
  '</title><script>alert(1)</script>',
  '</script><script>alert(1)</script>',
  '<!--',
  '&lt;b&gt;bold&lt;/b&gt;',
  '\u2028\u2029 line separators',
  'javascript:alert(1)',
  '{{constructor.constructor("alert(1)")()}}',
];

describe('hostile input', () => {
  it.each(HOSTILE)('escapes %j everywhere it is reflected', (query) => {
    const { status, html } = demoSite.fetch(`/search?q=${encodeURIComponent(query)}`);
    expect(status).toBe(200);
    const { root, errors } = parseStrict(html);
    expect(errors).toEqual([]);
    if (/[<>"']/.test(query)) expect(html).not.toContain(query);
    // The query only ever lands as text or as an attribute value: no element, attribute or script comes from it.
    const reference = parseStrict(demoSite.fetch('/search?q=harmless').html).root;
    const shape = (r: typeof root): string[] =>
      findAll(r, () => true).map((e) => `${e.tag}[${[...e.attrs.keys()].join(',')}]`);
    expect(shape(root)).toEqual(shape(reference));
    for (const e of findAll(root, () => true)) {
      for (const name of e.attrs.keys()) expect(name.startsWith('on')).toBe(false);
    }
    for (const s of findAll(root, (e) => e.tag === 'script')) {
      const code = s.children.map((c) => (c.kind === 'text' ? c.text : '')).join('');
      // Executable scripts never carry the query; the JSON state blob carries it as a string value and still parses.
      if (s.attrs.get('type') === undefined) expect(code).not.toContain('alert(1)');
      else expect(() => JSON.parse(code)).not.toThrow();
    }
    expect(html).not.toMatch(/[\u2028\u2029]/);
  });

  it('survives malformed encoding, control characters and lone surrogates', () => {
    for (const q of ['%', '%zz', '%E0%A4%A', '%00%01%1f', '%ED%A0%80', 'a'.repeat(5000), '\uD800', '\uDFFFx']) {
      const { status, html } = demoSite.fetch(`/search?q=${q}`);
      expect(status).toBe(200);
      expect(parseStrict(html).errors).toEqual([]);
      expect(html).not.toMatch(/[\u0000-\u0008]/);
    }
  });

  it('shortens very long queries', () => {
    const html = demoSite.fetch(`/search?q=${'a'.repeat(500)}`).html;
    expect(html).toContain('shortened to its first 100 characters');
    expect(html).not.toContain('a'.repeat(101));
  });
});
