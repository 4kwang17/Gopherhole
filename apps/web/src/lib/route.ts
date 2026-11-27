/**
 * Where the client is, encoded in the page URL's query string so a location can
 * be shared and the browser's back and forward buttons work.
 *
 *   /                                 root menu (empty selector)
 *   /?s=<selector>                    the menu or document at <selector>
 *   /?s=<selector>&q=<search>         a type 7 search
 *   /?view=replay[&task=<id>]         the replay view
 *
 * Selectors contain `#`, `?`, `&` and `/`, so values are percent-encoded. `/ : @ ?`
 * are legal inside a query and stay readable; everything else that could be read
 * as structure (`# & + = %`, spaces) is encoded.
 */

export type Route =
  | { readonly view: 'browse'; readonly selector: string; readonly search?: string }
  | { readonly view: 'replay'; readonly task?: string };

export type BrowseRoute = Extract<Route, { view: 'browse' }>;

export const ROOT: BrowseRoute = { view: 'browse', selector: '' };

const KEEP: Readonly<Record<string, string>> = { '%2F': '/', '%3A': ':', '%40': '@', '%3F': '?' };

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** Percent-encodes one query value. Lone surrogates (never valid UTF-8) become U+FFFD. */
export function encodeQueryValue(value: string): string {
  return encodeURIComponent(value.replace(LONE_SURROGATE, '�')).replace(
    /%(?:2F|3A|40|3F)/g,
    (match) => KEEP[match] ?? match,
  );
}

/** Reads a route from `location.search` (with or without the leading `?`). */
export function parseRoute(search: string): Route {
  const params = new URLSearchParams(search);
  if (params.get('view') === 'replay') {
    const task = params.get('task');
    return task === null || task === '' ? { view: 'replay' } : { view: 'replay', task };
  }
  const selector = params.get('s') ?? '';
  const query = params.get('q');
  return query === null ? { view: 'browse', selector } : { view: 'browse', selector, search: query };
}

/** The query string for a route: `''` for the root menu, otherwise starting with `?`. */
export function formatRoute(route: Route): string {
  if (route.view === 'replay') {
    return route.task === undefined || route.task === ''
      ? '?view=replay'
      : `?view=replay&task=${encodeQueryValue(route.task)}`;
  }
  if (route.selector === '' && route.search === undefined) return '';
  const base = `?s=${encodeQueryValue(route.selector)}`;
  return route.search === undefined ? base : `${base}&q=${encodeQueryValue(route.search)}`;
}

export function sameRoute(a: Route, b: Route): boolean {
  return formatRoute(a) === formatRoute(b);
}

/** Cache key for one Gopher request. NUL cannot occur in a selector. */
export function requestKey(selector: string, search: string | undefined): string {
  return search === undefined ? selector : `${selector}\u0000${search}`;
}
