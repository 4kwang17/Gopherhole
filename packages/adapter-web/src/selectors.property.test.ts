import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  canonicalAnchor,
  formatSelector,
  isWireSafe,
  pageFromUrl,
  pageUrl,
  parseSelector,
  searchPage,
  selectorForSearch,
  selectorForUrl,
  utf8Bytes,
  wellFormed,
  type PageRef,
  type PageTarget,
  type SiteTable,
  type ValidSelector,
} from './selectors';
import { createShortIdTable, fitSelector } from './short-ids';

const REMOTE = ['en.wikipedia.org', 'docs.python.org', 'www.rfc-editor.org'];
const LOCAL = ['demo'];
const sites: SiteTable = { remote: new Set(REMOTE), local: new Set(LOCAL) };
const SERVED = new Set([...REMOTE, ...LOCAL]);

const host = fc.constantFrom(...REMOTE, ...LOCAL);

/** A served page, built the way the gateway builds one: from a URL. */
const pageRef: fc.Arbitrary<PageRef> = fc
  .tuple(host, fc.webPath(), fc.option(fc.webQueryParameters(), { nil: undefined }))
  .map(([h, path, query]) => pageFromUrl(`https://${h}${path}${query === undefined ? '' : `?${query}`}`, sites))
  .filter((found): found is NonNullable<typeof found> => found !== null)
  .map((found) => found.page);

const nodeId = fc.stringMatching(/^[a-z0-9][a-z0-9.-]{0,12}$/);

const target: fc.Arbitrary<PageTarget> = fc.oneof(
  fc.constant<PageTarget>({ kind: 'root' }),
  fc.record({ kind: fc.constant('node' as const), id: nodeId, offset: fc.nat({ max: 100_000 }) }),
  fc
    .string({ unit: 'grapheme', minLength: 1, maxLength: 30 })
    .map(canonicalAnchor)
    .filter((a) => a !== '')
    .map((anchor): PageTarget => ({ kind: 'anchor', anchor })),
  fc.string({ unit: 'grapheme', minLength: 1, maxLength: 20 }).map((param): PageTarget => ({ kind: 'search', param })),
);

const validSelector: fc.Arbitrary<ValidSelector> = fc.oneof(
  fc.nat({ max: 10_000 }).map((offset): ValidSelector => ({ kind: 'root', offset })),
  fc.nat({ max: 10_000 }).map((offset): ValidSelector => ({ kind: 'about', offset })),
  fc.tuple(pageRef, target).map(([page, t]): ValidSelector => ({ kind: 'page', page, target: t })),
);

/** Strings built to confuse a host check: served hosts glued to tricks and noise. */
const adversarial = fc
  .tuple(
    fc.constantFrom('', '/', '//', 'URL:', '~'),
    fc.constantFrom(...REMOTE, ...LOCAL, 'evil.com', 'gopher.test', '127.0.0.1', '[::1]', 'localhost', ''),
    fc.constantFrom('', '@', ':', ':443', ':8080', '\\', '.', '%2e', '%40', '#', '?', '/', '//', '@evil.com', '.evil.com', '。', '．'),
    fc.string({ unit: 'binary', maxLength: 40 }),
  )
  .map((parts) => parts.join(''));

const anyInput = fc.oneof(fc.string({ unit: 'binary', maxLength: 80 }), adversarial);

function assertServed(parsed: ReturnType<typeof parseSelector>) {
  if (parsed.kind !== 'page') return;
  expect(SERVED.has(parsed.page.host)).toBe(true);
  const url = new URL(pageUrl(parsed.page));
  expect(url.protocol).toBe('https:');
  expect(url.hostname).toBe(parsed.page.host);
  expect(url.port).toBe('');
  expect(url.username + url.password).toBe('');
  expect(parsed.page.local).toBe(LOCAL.includes(parsed.page.host));
}

describe('selector scheme properties', () => {
  it('round trip: a canonical selector parses back to what made it', () => {
    fc.assert(
      fc.property(validSelector, (selector) => {
        const expected =
          selector.kind === 'page' && selector.target.kind === 'search'
            ? { ...selector, target: { kind: 'search' as const, param: wellFormed(selector.target.param) } }
            : selector;
        expect(parseSelector(formatSelector(selector), sites)).toEqual(expected);
      }),
      { numRuns: 500 },
    );
  });

  it('normalization is idempotent for any input that parses', () => {
    fc.assert(
      fc.property(anyInput, (input) => {
        const once = parseSelector(input, sites);
        if (once.kind === 'invalid' || once.kind === 'short') return;
        const twice = parseSelector(formatSelector(once), sites);
        expect(twice).toEqual(once);
      }),
      { numRuns: 1000 },
    );
  });

  it('parsing never throws, and nothing that parses names a host outside the allowlist', () => {
    fc.assert(
      fc.property(anyInput, (input) => {
        assertServed(parseSelector(input, sites));
      }),
      { numRuns: 2000 },
    );
  });

  it('a URL is served only when its host is, and its selector parses back to that page', () => {
    const url = fc.oneof(
      fc.webUrl({ withQueryParameters: true, withFragments: true }),
      fc.tuple(host, fc.webPath(), fc.webFragments()).map(([h, p, f]) => `https://${h}${p}#${f}`),
      adversarial.map((s) => `https://${s}`),
    );
    fc.assert(
      fc.property(url, (u) => {
        const selector = selectorForUrl(u, sites);
        let parsedUrl: URL | null = null;
        try {
          parsedUrl = new URL(u);
        } catch {
          // not a URL at all
        }
        if (selector === null) return;
        expect(parsedUrl).not.toBeNull();
        expect(SERVED.has((parsedUrl as URL).hostname)).toBe(true);
        const parsed = parseSelector(selector, sites);
        expect(parsed.kind).toBe('page');
        assertServed(parsed);
        if (parsed.kind === 'page') expect(parsed.page.host).toBe((parsedUrl as URL).hostname);
      }),
      { numRuns: 1000 },
    );
  });

  it('limits: a fitted selector holds no TAB, CR, LF or NUL and is at most 255 UTF-8 bytes', () => {
    const table = createShortIdTable(100_000);
    const longPage = fc
      .tuple(host, fc.string({ unit: 'binary', minLength: 0, maxLength: 400 }))
      .map(([h, junk]) => `https://${h}/${junk}`);
    fc.assert(
      fc.property(fc.oneof(validSelector.map(formatSelector), longPage.map((u) => selectorForUrl(u, sites) ?? '')), (longForm) => {
        const wire = fitSelector(longForm, table);
        expect(isWireSafe(wire)).toBe(true);
        expect(/[\t\r\n\0]/.test(wire)).toBe(false);
        expect(utf8Bytes(wire)).toBeLessThanOrEqual(255);
        if (wire.startsWith('~')) {
          expect(table.lookup(wire.slice(1))).toBe(longForm);
          expect(fitSelector(longForm, table)).toBe(wire); // stable
        } else {
          expect(wire).toBe(longForm);
        }
      }),
      { numRuns: 1000 },
    );
  });

  it('minted selectors hold no forbidden characters even before fitting', () => {
    const input = fc.tuple(host, fc.string({ unit: 'binary', maxLength: 60 }), fc.string({ unit: 'binary', maxLength: 20 }));
    fc.assert(
      fc.property(input, ([h, rest, param]) => {
        for (const s of [selectorForUrl(`https://${h}/${rest}`, sites), selectorForSearch(`https://${h}/${rest}`, param, sites)]) {
          if (s !== null) expect(/[\t\r\n\0]/.test(s)).toBe(false);
        }
      }),
      { numRuns: 1000 },
    );
  });

  it('a search lands on the same host, with the search string recoverable from the query', () => {
    fc.assert(
      fc.property(pageRef, fc.stringMatching(/^[a-z]{1,8}$/), fc.string({ unit: 'grapheme', maxLength: 40 }), (page, param, text) => {
        const result = searchPage(page, param, text);
        expect(result.host).toBe(page.host);
        const url = new URL(pageUrl(result));
        expect(url.hostname).toBe(page.host);
        expect(url.searchParams.getAll(param).at(-1)).toBe(text);
      }),
      { numRuns: 500 },
    );
  });
});
