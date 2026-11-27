import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { demoPaths, demoSite } from './index';
import { findAll, parseStrict } from './testing/html-check';

/** Strings shaped like request paths, with hostile characters mixed in. */
const pathLike = fc
  .array(
    fc.oneof(
      fc.constantFrom('/', '//', '?', '#', '&', '=', '%', '%2F', '%00', '..', '.', 'search', 'news', 'q=', '<', '>', '"', "'", '\\', ' '),
      fc.string({ maxLength: 8 }),
      fc.string({ unit: 'grapheme', maxLength: 4 }),
    ),
    { maxLength: 12 },
  )
  .map((parts) => parts.join(''));

/** Everything but link targets: what a not-found page says regardless of where it was asked for. */
function withoutHrefs(html: string): string {
  return html.replace(/(href|action)="[^"]*"/g, '$1=""');
}

describe('fetch never throws', () => {
  it('returns 200 or 404 with an HTML document for any string', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string({ unit: 'binary', maxLength: 200 }), pathLike), (input) => {
        const res = demoSite.fetch(input);
        expect([200, 404]).toContain(res.status);
        expect(res.html.startsWith('<!doctype html>')).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  it('tolerates values that are not strings at all', () => {
    for (const bad of [undefined, null, 42, {}, [], Symbol('x')]) {
      const res = demoSite.fetch(bad as unknown as string);
      expect([200, 404]).toContain(res.status);
    }
  });

  it('is deterministic for any string', () => {
    fc.assert(
      fc.property(pathLike, (input) => {
        expect(demoSite.fetch(input)).toEqual(demoSite.fetch(input));
      }),
      { numRuns: 100 },
    );
  });
});

describe('not-found pages', () => {
  const reference = withoutHrefs(demoSite.fetch('/missing').html);

  it('are well-formed and never echo the path', () => {
    fc.assert(
      fc.property(pathLike, (tail) => {
        const path = `/x${tail}`.split(/[?#]/)[0] ?? '/x';
        if (demoPaths.includes(path) || path === '/search') return;
        const res = demoSite.fetch(path);
        expect(res.status).toBe(404);
        expect(parseStrict(res.html).errors).toEqual([]);
        expect(withoutHrefs(res.html)).toBe(reference);
      }),
      { numRuns: 150 },
    );
  });
});

describe('search pages', () => {
  const known = new Set<string>();
  for (const path of [...demoPaths, '/search?q=bridge', '/search?q=zzzz']) {
    for (const e of findAll(parseStrict(demoSite.fetch(path).html).root, () => true)) {
      known.add(e.tag);
      for (const name of e.attrs.keys()) known.add(`${e.tag}@${name}`);
    }
  }
  const scripts = (html: string): string[] =>
    findAll(parseStrict(html).root, (e) => e.tag === 'script').map((e) => e.attrs.get('type') ?? 'classic');
  const referenceScripts = scripts(demoSite.fetch('/search?q=zzzz').html);

  it('are well-formed for any query, which can add no element, attribute or script', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 120 }), fc.constantFrom('', 'relevance', 'newest', '<x>'), (q, sort) => {
        const res = demoSite.fetch(`/search?q=${encodeURIComponent(q)}&sort=${encodeURIComponent(sort)}`);
        expect(res.status).toBe(200);
        const { root, errors } = parseStrict(res.html);
        expect(errors).toEqual([]);
        for (const e of findAll(root, () => true)) {
          expect(known.has(e.tag), e.tag).toBe(true);
          for (const name of e.attrs.keys()) expect(known.has(`${e.tag}@${name}`), `${e.tag}@${name}`).toBe(true);
        }
        expect(scripts(res.html)).toEqual(referenceScripts);
      }),
      { numRuns: 120 },
    );
  });
});
