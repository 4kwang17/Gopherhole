import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { encodeQueryValue, formatRoute, parseRoute, requestKey, sameRoute, type Route } from './route';

/** Strings rich in the characters that break naive URL handling. */
const selectorText = fc.string({
  unit: fc.oneof(
    fc.constantFrom('#', '?', '&', '=', '+', '%', '/', ' ', ':', '@', '~', "'", '(', ')', '.', '%2F', '%23'),
    fc.string({ unit: 'binary', minLength: 1, maxLength: 1 }),
  ),
  maxLength: 40,
});

const routes: fc.Arbitrary<Route> = fc.oneof(
  fc.record({ view: fc.constant('browse' as const), selector: selectorText }),
  fc.record({ view: fc.constant('browse' as const), selector: selectorText, search: selectorText }),
  fc.constant<Route>({ view: 'replay' }),
  fc.record({ view: fc.constant('replay' as const), task: selectorText.filter((t) => t !== '') }),
);

describe('route', () => {
  it('reads the root from an empty query', () => {
    expect(parseRoute('')).toEqual({ view: 'browse', selector: '' });
    expect(formatRoute({ view: 'browse', selector: '' })).toBe('');
  });

  it('encodes a page selector with a node and a query readably but unambiguously', () => {
    const route: Route = { view: 'browse', selector: 'en.wikipedia.org/wiki/Gopher_(protocol)#history' };
    expect(formatRoute(route)).toBe('?s=en.wikipedia.org/wiki/Gopher_(protocol)%23history');
    expect(formatRoute({ view: 'browse', selector: 'demo#?q', search: 'night ferry & more' })).toBe(
      '?s=demo%23?q&q=night%20ferry%20%26%20more',
    );
  });

  it('keeps + and % literal through a round trip', () => {
    const route: Route = { view: 'browse', selector: 'x.org/a+b?c=%20', search: '1+1=2' };
    expect(parseRoute(formatRoute(route))).toEqual(route);
  });

  it('round-trips every route', () => {
    fc.assert(
      fc.property(routes, (route) => {
        expect(parseRoute(formatRoute(route))).toEqual(route);
      }),
    );
  });

  it('never lets a selector leak into the URL fragment or split the query', () => {
    fc.assert(
      fc.property(selectorText, selectorText, (selector, search) => {
        const query = formatRoute({ view: 'browse', selector, search });
        const url = new URL(query, 'http://example.test/');
        expect(url.hash).toBe('');
        expect([...url.searchParams.keys()]).toEqual(['s', 'q']);
      }),
    );
  });

  it('replaces lone surrogates instead of throwing', () => {
    expect(encodeQueryValue('a\uD800b')).toBe('a%EF%BF%BDb');
  });

  it('reads the replay view and its task', () => {
    expect(parseRoute('?view=replay')).toEqual({ view: 'replay' });
    expect(parseRoute('?view=replay&task=wiki-rfc')).toEqual({ view: 'replay', task: 'wiki-rfc' });
    expect(sameRoute({ view: 'replay' }, { view: 'replay', task: '' })).toBe(true);
  });

  it('gives a search its own cache key', () => {
    expect(requestKey('demo#?q', undefined)).not.toBe(requestKey('demo#?q', ''));
  });
});
