/**
 * Assembles a full page around its main content.
 *
 * Profiles set how much of the usual machinery a page carries:
 * - `full`: articles, home and section pages, the heaviest, like an ad-funded article page;
 * - `search`: the same machinery with a smaller state blob;
 * - `reference`: the Town Guide, with one ad slot, no module registry and a small state blob;
 * - `light`: the about and not-found pages, with critical CSS, chrome and a short consent stub only.
 */
import { INERT_ORIGIN, SITE_NAME } from '../content/site';
import { esc } from '../html';
import {
  adScript,
  consentScript,
  jsonLd,
  moduleScript,
  stateScript,
  tagScript,
  type AdSlot,
  type PageInfo,
} from './bloat';
import { adSlot, cookieBanner, footer, header, navigationData, newsletterModal, type NavKey } from './chrome';
import { sprite } from './images';
import { CRITICAL_CSS, utilityStylesheet } from './styles';

export type Profile = 'full' | 'search' | 'reference' | 'light';

export interface PageSpec {
  /** Page path, used to compute every relative link. */
  readonly path: string;
  /** Path written into inert data (canonical URL, state). Defaults to `path`; a not-found page never echoes its input. */
  readonly canonicalPath?: string;
  readonly title: string;
  readonly description: string;
  readonly profile: Profile;
  readonly nav: NavKey;
  readonly bodyClass: string;
  readonly info: PageInfo;
  /** HTML inside `<main>`. */
  readonly main: string;
  /** HTML inside the right-hand rail, or empty for a single-column page. */
  readonly rail: string;
  /** Ad slots placed by the page itself (in the main column or the rail). */
  readonly pageSlots: readonly AdSlot[];
  readonly jsonLd: unknown;
  /** Page-specific part of the application state. */
  readonly state: Record<string, unknown>;
  readonly ogType?: string;
}

const LEADERBOARD: AdSlot = { id: 'ad-top', kind: 'leaderboard' };
const BOTTOM: AdSlot = { id: 'ad-bottom', kind: 'leaderboard' };

export function renderPage(spec: PageSpec): string {
  const { profile } = spec;
  const heavy = profile === 'full' || profile === 'search';
  const withAds = profile !== 'light';
  const slots: AdSlot[] = [...(heavy ? [LEADERBOARD] : []), ...spec.pageSlots, ...(heavy ? [BOTTOM] : [])];
  const own = spec.canonicalPath ?? spec.path;
  const canonical = `${INERT_ORIGIN}${own}`;

  const head =
    '<head>' +
    '<meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    `<title>${esc(spec.title)}</title>` +
    `<meta name="description" content="${esc(spec.description)}">` +
    '<meta name="robots" content="index, follow, max-image-preview:large">' +
    '<meta name="theme-color" content="#14213d">' +
    `<meta property="og:site_name" content="${esc(SITE_NAME)}">` +
    `<meta property="og:type" content="${esc(spec.ogType ?? 'website')}">` +
    `<meta property="og:title" content="${esc(spec.title)}">` +
    `<meta property="og:description" content="${esc(spec.description)}">` +
    `<meta property="og:url" content="${esc(canonical)}">` +
    `<meta property="og:image" content="https://images.lantern.example.invalid/og${esc(own === '/' ? '/home' : own)}.jpg">` +
    '<link rel="icon" href="data:,">' +
    `<style id="critical-css">${CRITICAL_CSS}</style>` +
    `<script>${consentScript(profile === 'light' ? 12 : 64)}</script>` +
    `<script>${tagScript(spec.info)}</script>` +
    (withAds ? `<script>${adScript(slots, spec.info)}</script>` : '') +
    jsonLd(spec.jsonLd) +
    (profile !== 'light' ? `<style id="site-css">${utilityStylesheet()}</style>` : '') +
    '</head>';

  const layoutClass = spec.rail ? 'layout' : 'layout layout--single';
  const body =
    `<body class="${esc(spec.bodyClass)}">` +
    sprite(heavy) +
    '<a class="sr-only sr-only--focusable" href="#main">Skip to main content</a>' +
    (heavy ? adSlot(LEADERBOARD) : '') +
    header(spec.path, spec.nav) +
    `<div class="${layoutClass}">` +
    `<main id="main" class="main">${spec.main}</main>` +
    (spec.rail ? `<aside class="rail" aria-label="More from the Lantern">${spec.rail}</aside>` : '') +
    '</div>' +
    (heavy ? adSlot(BOTTOM) : '') +
    footer(spec.path) +
    (profile !== 'light' ? newsletterModal(spec.path) : '') +
    cookieBanner(spec.path) +
    stateScript(
      { pageType: spec.info.pageType, route: own, navigation: navigationData(), ...spec.state },
      { rich: heavy },
    ) +
    (profile === 'full' ? `<script>${moduleScript()}</script>` : '') +
    '</body>';

  return `<!doctype html><html lang="en-GB" class="no-js">${head}${body}</html>`;
}
