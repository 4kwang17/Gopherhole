/**
 * Properties of the whole gateway, on fakes:
 * - `resolve` never rejects, and a failure is always a type 3 item;
 * - provenance (gopher-protocol.md invariant 6): every `1` and `7` item carries a selector
 *   the gateway minted, within the limits, whose target host is on the allowlist;
 * - following any selector the gateway emitted only ever fetches allowlisted hosts.
 */
import { MIN_BUDGET_TOKENS } from '@gopherhole/core';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseSelector } from './selectors';
import { setup } from './testing/harness';

const SERVED = new Set(['en.wikipedia.org', 'docs.python.org', 'www.rfc-editor.org']);
const sites = { remote: SERVED, local: new Set<string>() };

const hrefs = fc.oneof(
  fc.webUrl({ withQueryParameters: true, withFragments: true }),
  fc
    .tuple(
      fc.constantFrom('https://', 'http://', '//', ''),
      fc.constantFrom('en.wikipedia.org', 'docs.python.org', 'evil.example', 'en.wikipedia.org.evil.example', '127.0.0.1', 'localhost'),
      fc.constantFrom('', ':443', ':8443', '@evil.example'),
      fc.webPath(),
      fc.option(fc.webQueryParameters(), { nil: undefined }),
      fc.option(fc.webFragments(), { nil: undefined }),
    )
    .map(([scheme, host, tail, path, q, f]) => `${scheme}${host}${tail}${path}${q === undefined ? '' : `?${q}`}${f === undefined ? '' : `#${f}`}`),
  fc.webPath(),
  fc.constantFrom('javascript:alert(1)', 'mailto:a@b.c', 'data:text/html,x', 'file:///etc/passwd', '#top', '?q=1'),
  fc.string({ unit: 'grapheme-ascii', maxLength: 300 }).map((s) => `/wiki/${s}`),
);

const attr = (s: string) => s.replace(/"/g, '%22').replace(/[<>]/g, '');

const pageHtml = fc
  .record({
    links: fc.array(hrefs, { maxLength: 12 }),
    forms: fc.array(fc.tuple(hrefs, fc.string({ unit: 'grapheme-ascii', minLength: 1, maxLength: 10 })), { maxLength: 3 }),
  })
  .map(
    ({ links, forms }) =>
      `<title>T</title>${links.map((h, i) => `<a href="${attr(h)}">L${i}</a>`).join('')}${forms
        .map(([a, n]) => `<form action="${attr(a)}"><input name="${attr(n)}">`)
        .join('')}`,
  );

describe('gateway properties', () => {
  it('provenance: every 1 and 7 item is minted, within limits, and leads only to allowlisted hosts', async () => {
    await fc.assert(
      fc.asyncProperty(pageHtml, fc.option(fc.integer({ min: MIN_BUDGET_TOKENS, max: 4000 }), { nil: undefined }), async (body, maxTokens) => {
        const { net, gateway } = setup();
        net.route('https://en.wikipedia.org/wiki/P', { status: 200, headers: { 'content-type': 'text/html' }, body });
        const res = await gateway.resolve('en.wikipedia.org/wiki/P', maxTokens === undefined ? {} : { maxTokens });
        expect(res.kind).toBe('menu');
        if (res.kind !== 'menu') return;
        for (const item of res.menu.items) {
          expect(/[\t\r\n\0]/.test(item.selector)).toBe(false);
          expect(Buffer.byteLength(item.selector)).toBeLessThanOrEqual(255);
          if (item.type !== '1' && item.type !== '7') continue;
          expect([item.host, item.port]).toEqual(['gopher.test', 70]);
          if (item.selector.startsWith('~')) {
            // A short id must name something the gateway knows, and following it stays home.
            expect(gateway.toSelector(item.selector)).toBe(item.selector);
          } else {
            const parsed = parseSelector(item.selector, sites);
            expect(parsed.kind).toBe('page');
            if (parsed.kind === 'page') expect(SERVED.has(parsed.page.host)).toBe(true);
          }
        }
        // Follow every selectable item: whatever happens, no request leaves the allowlist.
        for (const item of res.menu.items) {
          if (item.type === '1' || item.type === '7') await gateway.resolve(item.selector, { search: 'x' });
        }
        for (const req of net.requests) expect(SERVED.has(new URL(req.url).hostname)).toBe(true);
      }),
      { numRuns: 150 },
    );
  });

  it('resolve never rejects, and a failure is always a type 3 item within the limits', async () => {
    const selector = fc.oneof(
      fc.string({ unit: 'binary', maxLength: 120 }),
      fc
        .tuple(fc.constantFrom('', '/', 'en.wikipedia.org', 'docs.python.org/3', 'about', '~', 'URL:', 'evil.example'), fc.string({ unit: 'binary', maxLength: 60 }))
        .map(([a, b]) => a + b),
    );
    const options = fc.record(
      {
        search: fc.string({ unit: 'binary', maxLength: 300 }),
        maxTokens: fc.oneof(fc.integer({ min: -10, max: 5000 }), fc.double()),
      },
      { requiredKeys: [] },
    );
    const { net, gateway } = setup();
    net.route('https://en.wikipedia.org/', { status: 200, headers: { 'content-type': 'text/html' }, body: '<title>W</title><h2 id="a">A</h2>' });
    await fc.assert(
      fc.asyncProperty(selector, options, async (s, o) => {
        const res = await gateway.resolve(s, o);
        expect(['menu', 'text']).toContain(res.kind);
        expect(/[\t\r\n\0]/.test(res.selector)).toBe(false);
        expect(Buffer.byteLength(res.selector)).toBeLessThanOrEqual(255);
        if (res.kind === 'menu') {
          for (const item of res.menu.items) {
            expect(Array.from(item.display).length).toBeLessThan(70);
            expect(/[\t\r\n\0]/.test(item.display + item.selector + item.host)).toBe(false);
          }
        }
        for (const req of net.requests) expect(SERVED.has(new URL(req.url).hostname)).toBe(true);
      }),
      { numRuns: 500 },
    );
  });
});
