/**
 * DEVELOPMENT ONLY. Canned gateway responses for `npm run dev:mock` and tests.
 * The page contents and every number here are invented to exercise the client.
 * They are not measurements and must never be shown as results.
 */
import type { MenuItem } from '@gopherhole/core';
import type { InfoView, InspectView, ResolveView } from '@gopherhole/server/api-types';
import { MOCK_HOST, MOCK_PORT, dir, doc, error, estimate, find, info, menuView, out, serializeMenu, textView, byteLength } from './wire';

const WIKI = 'en.wikipedia.org/wiki/Gopher_(protocol)';
const RFC = 'www.rfc-editor.org/rfc/rfc1436';

export const MOCK_INFO: InfoView = {
  name: 'gopherhole',
  version: '0.1.0',
  gopherHost: MOCK_HOST,
  gopherPort: MOCK_PORT,
  minBudgetTokens: 128,
  sites: [
    { host: 'demo', label: 'Demo Daily, a synthetic news site', selector: 'demo', local: true },
    { host: 'en.wikipedia.org', label: 'en.wikipedia.org', selector: WIKI, local: false },
    { host: 'www.rfc-editor.org', label: 'www.rfc-editor.org', selector: RFC, local: false },
  ],
};

const ROOT_ITEMS = [
  info('Gopherhole: web pages recompiled into Gopher menus.'),
  info(''),
  info('Bundled site'),
  dir('Demo Daily, a synthetic news site', 'demo'),
  info(''),
  info('Allowlisted sites'),
  dir('en.wikipedia.org', WIKI),
  dir('www.rfc-editor.org', RFC),
  info(''),
  doc('About this gateway', 'about'),
];

const DEMO_ITEMS = [
  info('Demo Daily'),
  info('A synthetic news site bundled with the gateway.'),
  info(''),
  find('Search Demo Daily', 'demo#?q'),
  info(''),
  info('Top stories'),
  doc('Night ferry returns after a ten-year pause', 'demo#n1'),
  doc('Lighthouse logbook goes on display at the museum', 'demo#n2'),
  doc('Harbour market extends its winter hours', 'demo#n3'),
  info(''),
  dir('Sections', 'demo#sections'),
  dir('Weather (this page fails, to show an error)', 'demo/weather'),
  out('Sponsor: a link that leaves the gateway', 'https://example.com/sponsor'),
];

const STORIES: Readonly<Record<string, { title: string; lines: string[] }>> = {
  'demo#n1': {
    title: 'Night ferry returns after a ten-year pause',
    lines: [
      'Night ferry returns after a ten-year pause',
      '',
      'The night crossing between the harbour and Gull Island ran',
      'again on Saturday for the first time since 2016. The ferry',
      'leaves the north pier at 22:40 and returns at 01:15.',
      '',
      '. A line that starts with a dot is sent with one extra dot.',
      '',
      'Tickets cost the same as the day crossing.',
    ],
  },
  'demo#n2': {
    title: 'Lighthouse logbook goes on display',
    lines: [
      'Lighthouse logbook goes on display at the museum',
      '',
      'The logbook kept at the point lighthouse from 1891 to 1937',
      'is on display in the museum’s east room until March.',
    ],
  },
  'demo#n3': {
    title: 'Harbour market extends its winter hours',
    lines: ['Harbour market extends its winter hours', '', 'The market now stays open until 20:00 on Fridays.'],
  },
};

const WIKI_ITEMS = [
  info('Gopher (protocol)'),
  info(''),
  doc('Introduction', `${WIKI}#intro`),
  dir('History', `${WIKI}#history`),
  doc('Protocol', `${WIKI}#protocol`),
  doc('Item types', `${WIKI}#item-types`),
  info(''),
  find('Search en.wikipedia.org', 'en.wikipedia.org/w/index.php#?search'),
  dir('RFC 1436 on www.rfc-editor.org', RFC),
  dir('A page that fails (to show an error)', 'en.wikipedia.org/wiki/Gopher_(missing)'),
  out('A link outside the allowlist', 'https://example.org/gopher-history'),
];

const WIKI_HISTORY = [
  info('History'),
  info(''),
  doc('Origins at the University of Minnesota', `${WIKI}#origins`),
  doc('Decline', `${WIKI}#decline`),
];

const WIKI_TEXT: Readonly<Record<string, string[]>> = {
  [`${WIKI}#intro`]: [
    'Gopher is a protocol for distributing and searching documents',
    'over the Internet, designed in 1991. Documents are arranged as',
    'menus of typed items, which made it simple to serve and to read',
    'on the text terminals of the time.',
  ],
  [`${WIKI}#protocol`]: [
    'A client opens a TCP connection, usually to port 70, sends a',
    'selector string followed by CR LF, and reads the response until',
    'the server closes the connection. A menu line holds a type',
    'character, a display string, a selector, a host and a port,',
    'separated by tabs.',
  ],
  [`${WIKI}#item-types`]: ['0  text file', '1  menu', '3  error', '7  search', 'h  link to a URL (common extension)', 'i  informational line (common extension)'],
  [`${WIKI}#origins`]: ['Gopher was developed at the University of Minnesota and released in 1991.'],
  [`${WIKI}#decline`]: ['Use of Gopher fell in the mid-1990s as the World Wide Web spread.'],
};

const RFC_ITEMS = [
  info('RFC 1436: The Internet Gopher Protocol'),
  info(''),
  doc('Status of this memo', `${RFC}#status`),
  doc('1. Introduction', `${RFC}#section-1`),
  doc('2. The model', `${RFC}#section-2`),
  doc('3. Protocol specification', `${RFC}#section-3`),
];

const RFC_TEXT: Readonly<Record<string, string[]>> = {
  [`${RFC}#status`]: ['This memo provides information for the Internet community.'],
  [`${RFC}#section-1`]: ['The Internet Gopher protocol is designed for distributed', 'document search and retrieval.'],
  [`${RFC}#section-2`]: ['Documents reside on many servers. Gopher clients present a', 'hierarchy of menus and documents.'],
  [`${RFC}#section-3`]: ['A client sends a selector string. The server replies with the', 'object and closes the connection.'],
};

const ABOUT = [
  'About this gateway',
  '',
  'Gopherhole fetches pages from an allowlist of sites, compiles',
  'their HTML into Gopher menus (RFC 1436) and serves them three',
  'ways: over Gopher on TCP, as an MCP server, and in this client.',
  '',
  'Menus hold typed items: 1 for a menu, 0 for a text document,',
  '7 for a search. An agent fetches only the branch it needs.',
  '',
  'This is the development mock. Its pages and numbers are canned.',
];

function errorView(selector: string, message: string): ResolveView {
  return menuView(selector, [error(message)]);
}

const DEMO = { page: 'demo', sourceUrl: '/demo/' } as const;
const WIKI_PAGE = { page: WIKI, sourceUrl: `https://${WIKI}` } as const;
const RFC_PAGE = { page: RFC, sourceUrl: `https://${RFC}` } as const;

/** The display string of the menu item that links to `selector`. */
function titleOf(selector: string, items: readonly MenuItem[]): string {
  return items.find((item) => item.selector === selector)?.display ?? selector;
}

const SERVED = new Set(MOCK_INFO.sites.map((site) => site.host));

/** `/api/resolve` also takes an https:// URL of a served site and answers with the normalized selector. */
function fromUrl(text: string): { selector: string } | { error: string } {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { error: 'That address could not be read.' };
  }
  if (!SERVED.has(url.hostname)) return { error: `${url.hostname} is not on this gateway's allowlist.` };
  const path = url.pathname === '/' ? '' : url.pathname;
  return { selector: `${url.hostname}${path}${url.search}` };
}

export function mockResolve(selector: string, search: string | undefined): ResolveView {
  let s = selector.replace(/^\//, '');
  if (/^https?:\/\//.test(s)) {
    const target = fromUrl(s);
    if ('error' in target) return errorView(s, target.error);
    s = target.selector;
  }
  if (search !== undefined) return mockSearch(s, search);
  if (s === '') return menuView(s, ROOT_ITEMS);
  if (s === 'about') return textView(s, ABOUT, { title: 'About this gateway' });
  if (s === 'demo') return menuView(s, DEMO_ITEMS, { ...DEMO, title: 'Demo Daily' });
  if (s === 'demo#sections') {
    return menuView(s, [info('Sections'), info(''), dir('Harbour', 'demo#sec-harbour'), dir('Culture', 'demo#sec-culture')], { ...DEMO, title: 'Sections' });
  }
  if (s === 'demo#sec-harbour') return menuView(s, [info('Harbour'), doc(STORIES['demo#n1']?.title ?? '', 'demo#n1')], { ...DEMO, title: 'Harbour' });
  if (s === 'demo#sec-culture') return menuView(s, [info('Culture'), doc(STORIES['demo#n2']?.title ?? '', 'demo#n2')], { ...DEMO, title: 'Culture' });
  const story = STORIES[s];
  if (story) return textView(s, story.lines, { ...DEMO, title: story.title });
  if (s === WIKI) return menuView(s, WIKI_ITEMS, { ...WIKI_PAGE, title: 'Gopher (protocol)' });
  if (s === `${WIKI}#history`) return menuView(s, WIKI_HISTORY, { ...WIKI_PAGE, title: 'History' });
  const wikiText = WIKI_TEXT[s];
  if (wikiText) return textView(s, wikiText, { ...WIKI_PAGE, title: titleOf(s, [...WIKI_ITEMS, ...WIKI_HISTORY]) });
  if (s === RFC) return menuView(s, RFC_ITEMS, { ...RFC_PAGE, title: 'RFC 1436: The Internet Gopher Protocol' });
  const rfcText = RFC_TEXT[s];
  if (rfcText) return textView(s, rfcText, { ...RFC_PAGE, title: titleOf(s, RFC_ITEMS) });
  if (s === 'demo/weather') return errorView(s, 'The demo site answered with status 503 for /weather.');
  if (s.startsWith('en.wikipedia.org/wiki/Gopher_(missing)')) return errorView(s, 'en.wikipedia.org answered with status 404.');
  return errorView(s, `Nothing is served at this selector: ${s}`);
}

/** A search answers with the result page's root menu: its own selector, page and source. */
function mockSearch(selector: string, search: string): ResolveView {
  const q = search.trim().toLowerCase();
  if (selector === 'demo#?q') {
    const results = `demo/search?q=${encodeURIComponent(search)}`;
    const hits = Object.entries(STORIES).filter(([, story]) => story.lines.join(' ').toLowerCase().includes(q));
    return menuView(
      results,
      [
        info(`Results for "${search}" on Demo Daily`),
        info(''),
        ...(hits.length === 0 ? [info('No stories match.')] : hits.map(([sel, story]) => doc(story.title, sel))),
      ],
      { page: results, sourceUrl: `/${results}`, title: 'Search results' },
    );
  }
  if (selector === 'en.wikipedia.org/w/index.php#?search') {
    const results = `en.wikipedia.org/w/index.php?search=${encodeURIComponent(search)}`;
    return menuView(results, [info(`Results for "${search}" on en.wikipedia.org`), info(''), dir('Gopher (protocol)', WIKI)], {
      page: results,
      sourceUrl: `https://${results}`,
      title: 'Search results',
    });
  }
  return errorView(selector, 'This selector is not a search.');
}

// ---------------------------------------------------------------------------
// Inspect: invented sizes. The three parts sum to raw.tokens, as the contract says.
// The demo page reports its pseudo-URL (https://demo/...), as the adapter does.
// ---------------------------------------------------------------------------

function inspectView(selector: string, url: string, title: string, rawBytes: number, code: number, boilerplate: number, items: Parameters<typeof serializeMenu>[0]): InspectView {
  const rawTokens = Math.ceil(rawBytes / 4);
  const wire = serializeMenu(items);
  return {
    selector,
    url,
    title,
    raw: { bytes: rawBytes, tokens: rawTokens },
    parts: { code, boilerplate, content: rawTokens - code - boilerplate },
    menu: { bytes: byteLength(wire), tokens: estimate(wire) },
  };
}

const INSPECT: Readonly<Record<string, InspectView>> = {
  demo: inspectView('demo', 'https://demo/', 'Demo Daily', 412_388, 71_950, 25_102, DEMO_ITEMS),
  [WIKI]: inspectView(WIKI, `https://${WIKI}`, 'Gopher (protocol) - Wikipedia', 391_602, 54_220, 36_890, WIKI_ITEMS),
  [RFC]: inspectView(RFC, `https://${RFC}`, 'RFC 1436: The Internet Gopher Protocol', 75_410, 1_950, 2_903, RFC_ITEMS),
};

/** Called with `ResolveView.page`, so the argument is always a page's root selector. */
export function mockInspect(page: string): InspectView | null {
  const known = INSPECT[page];
  if (known) return known;
  if (page.startsWith('demo/search?')) {
    return inspectView(page, `https://${page}`, 'Search results', 188_204, 39_870, 6_112, [info('Results')]);
  }
  return null;
}
