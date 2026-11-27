/**
 * The router. Pure and synchronous: output depends only on the input string.
 * Static pages are rendered once and kept; search pages are rendered per query.
 */
import { ARTICLES } from './content/articles';
import { GUIDE_PATH } from './content/guide';
import { SECTIONS, SITE_TITLE } from './content/site';
import { renderAbout, renderArticle, renderGuide, renderHome, renderNotFound, renderSearch, renderSection } from './render/pages';
import { search } from './search';
import type { DemoResponse, DemoSite } from './types';

const SEARCH_PATH = '/search';

const ROUTES: ReadonlyMap<string, () => string> = new Map<string, () => string>([
  ['/', renderHome],
  ...SECTIONS.map((s) => [s.path, () => renderSection(s.id)] as const),
  ...ARTICLES.map((a) => [a.path, () => renderArticle(a.path)] as const),
  [GUIDE_PATH, renderGuide],
  ['/about', renderAbout],
]);

/** Every path that returns 200, the search page included (without a query). */
export const demoPaths: readonly string[] = [...ROUTES.keys(), SEARCH_PATH];

const rendered = new Map<string, string>();

/** Deeper than this, a not-found page links as if it sat at the root. */
const MAX_NOT_FOUND_DEPTH = 16;

const FAILSAFE =
  '<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><title>Error</title></head>' +
  '<body><h1>Something went wrong</h1><p>The demo site could not render this page.</p></body></html>';

function notFound(path: string): DemoResponse {
  const depth = path.split('/').length - 2;
  const from = depth <= MAX_NOT_FOUND_DEPTH && path.length <= 512 ? path : '/';
  return { status: 404, html: renderNotFound(from) };
}

function route(pathAndQuery: string): DemoResponse {
  let input = pathAndQuery;
  const hash = input.indexOf('#');
  if (hash >= 0) input = input.slice(0, hash);
  const q = input.indexOf('?');
  let path = q >= 0 ? input.slice(0, q) : input;
  const query = q >= 0 ? input.slice(q + 1) : '';
  if (!path.startsWith('/')) path = `/${path}`;

  if (path === SEARCH_PATH) {
    const params = new URLSearchParams(query);
    return { status: 200, html: renderSearch(search(params.get('q') ?? '', params.get('sort') ?? '')) };
  }
  const render = ROUTES.get(path);
  if (!render) return notFound(path);
  let html = rendered.get(path);
  if (html === undefined) {
    html = render();
    rendered.set(path, html);
  }
  return { status: 200, html };
}

export const demoSite: DemoSite = {
  title: SITE_TITLE,
  fetch(pathAndQuery: string): DemoResponse {
    try {
      return route(typeof pathAndQuery === 'string' ? pathAndQuery : '/');
    } catch {
      return { status: 500, html: FAILSAFE };
    }
  },
};
