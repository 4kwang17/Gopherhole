/**
 * Decides what a sighted reader would not see, from tag names, attributes and inline
 * styles alone.
 *
 * Limits, stated plainly: hiding done in a stylesheet (a class rule, a media query, an
 * attribute selector, a `::before` swap) cannot be detected without a CSS engine, and
 * core has none. Text hidden that way passes through. So the gateway reduces hidden-text
 * prompt injection; it does not block it, and visible text can carry an injection too.
 */
import { attr, hasAttr, hasRole, tokens, type P5Element } from './dom';

/** Keep: descend and render. */
export const DROP_NONE = 0;
/** Drop the subtree; its bytes count as code (scripts, styles, trackers, hidden content). */
export const DROP_CODE = 1;
/** Drop the subtree; its bytes count as boilerplate (widgets and media without text). */
export const DROP_SKIP = 2;
export type Drop = typeof DROP_NONE | typeof DROP_CODE | typeof DROP_SKIP;

export interface Classified {
  readonly drop: Drop;
  /** Inherited invisibility that a descendant can undo. true hides, false shows again. */
  readonly vis?: boolean;
  readonly font?: boolean;
  readonly color?: boolean;
}

const NONE: Classified = { drop: DROP_NONE };
const CODE: Classified = { drop: DROP_CODE };
const SKIP: Classified = { drop: DROP_SKIP };

const CODE_TAGS = new Set([
  'script',
  'style',
  'template',
  'noscript',
  'link',
  'meta',
  'base',
  'iframe',
  'object',
  'embed',
  'applet',
  'param',
]);

const SKIP_TAGS = new Set([
  'svg',
  'canvas',
  'video',
  'audio',
  'map',
  'area',
  'select',
  'datalist',
  'option',
  'optgroup',
  'textarea',
  'button',
  'input',
  'title',
  'progress',
  'meter',
  'output',
  'track',
  'source',
  'rp',
]);

/** Utility classes that hide content in every common CSS framework. */
const HIDING_CLASSES = new Set([
  'sr-only',
  'sr-only-focusable',
  'visually-hidden',
  'visually-hidden-focusable',
  'visuallyhidden',
  'visuallyhidden-focusable',
  'screen-reader-text',
  'screen-reader-only',
  'screenreader-only',
  'sr-text',
  'a11y-hidden',
  'a11y-only',
  'element-invisible',
  'element-hidden',
  'hidden-visually',
  'offscreen',
  'off-screen',
  'text-hide',
]);

/** Classes that hide unless a responsive variant shows the element again at some width. */
const RESPONSIVE_HIDING_CLASSES = new Set(['hidden', 'hide', 'is-hidden', 'u-hidden', 'u-hide', 'd-none', 'invisible']);
const RESPONSIVE_SHOW = /^(?:(?:sm|md|lg|xl|2xl):(?!hidden$|invisible$)|d-(?:sm|md|lg|xl|xxl)-(?!none$)|(?:hidden|visible)-(?:xs|sm|md|lg|xl))/;

const AD_TOKEN =
  /^(?:ads?|adv|adverts?|advertisement|advertisements|advertising|sponsored|promoted|(?:ads?|advert|advertisement)[-_](?:slot|unit|container|wrapper|wrap|banner|box|block|label|placeholder|space|zone|frame|leaderboard|rail|top|bottom|inline|area|holder|region)s?|[a-z0-9]+[-_](?:ad|ads|advert|advertisement))$/;
const AD_ID = /(?:^|[-_])(?:gpt|dfp)[-_]ad|^(?:ads?|advert|advertisement)(?:[-_]|\d|$)/;
const AD_LABEL = /^(?:advertisement|advertising|ads?|sponsored(?: content)?)$/i;

/** True for containers that carry advertising, judged by class, id, data attributes and label. */
export function isAd(el: P5Element): boolean {
  for (const t of tokens(el, 'class')) if (AD_TOKEN.test(t)) return true;
  const id = attr(el, 'id');
  if (id !== undefined && AD_ID.test(id.toLowerCase())) return true;
  for (const a of el.attrs) if (/^data-(?:ad|ads|advert)(?:-|$)/.test(a.name)) return true;
  const label = attr(el, 'aria-label');
  if (label !== undefined && AD_LABEL.test(label.trim())) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Inline styles
// ---------------------------------------------------------------------------

function parseStyle(style: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const decl of style.split(';')) {
    const i = decl.indexOf(':');
    if (i < 0) continue;
    const prop = decl.slice(0, i).trim().toLowerCase();
    const value = decl
      .slice(i + 1)
      .trim()
      .toLowerCase()
      .replace(/\s*!\s*important\s*$/, '');
    if (prop !== '') m.set(prop, value);
  }
  return m;
}

interface Length {
  readonly n: number;
  readonly unit: string;
}

function parseLength(v: string | undefined): Length | null {
  if (v === undefined) return null;
  const m = /^(-?(?:\d+\.?\d*|\.\d+))([a-z%]*)/.exec(v.trim());
  if (!m) return null;
  return { n: parseFloat(m[1] as string), unit: m[2] as string };
}

/** Pixels for absolute and font-relative units (16px em); null for units we cannot resolve. */
function toPx(l: Length): number | null {
  if (l.n === 0) return 0;
  switch (l.unit) {
    case '':
    case 'px':
      return l.n;
    case 'em':
    case 'rem':
      return l.n * 16;
    case 'pt':
      return (l.n * 4) / 3;
    case 'pc':
      return l.n * 16;
    case 'in':
      return l.n * 96;
    case 'cm':
      return (l.n * 96) / 2.54;
    case 'mm':
      return (l.n * 96) / 25.4;
    case 'vw':
    case 'vh':
      return l.n * 10;
    default:
      return null;
  }
}

function isTiny(v: string | undefined): boolean {
  const l = parseLength(v);
  if (!l) return false;
  if (l.n === 0) return true;
  const px = toPx(l);
  return px !== null && px >= 0 && px <= 1;
}

function isFarNegative(v: string | undefined): boolean {
  const l = parseLength(v);
  if (!l) return false;
  if (l.unit === '%') return l.n <= -100;
  const px = toPx(l);
  return px !== null && px <= -500;
}

function alphaIsZero(alpha: string | undefined): boolean {
  if (alpha === undefined) return false;
  const n = parseFloat(alpha);
  if (Number.isNaN(n)) return false;
  return alpha.trim().endsWith('%') ? n <= 1 : n <= 0.01;
}

function transparentColor(v: string): boolean {
  const s = v.trim();
  if (s === 'transparent') return true;
  const fn = /^(?:rgba?|hsla?)\((.*)\)$/.exec(s);
  if (fn) {
    const inner = fn[1] as string;
    if (inner.includes('/')) return alphaIsZero(inner.split('/')[1]);
    return alphaIsZero(inner.split(',')[3]);
  }
  const hex = /^#([0-9a-f]{4}|[0-9a-f]{8})$/.exec(s);
  if (hex) {
    const h = hex[1] as string;
    return h.length === 4 ? h[3] === '0' : h.slice(6) === '00';
  }
  return false;
}

const NAMED: Record<string, string> = { white: '#ffffff', black: '#000000' };

function normalizeColor(v: string): string {
  const s = v.replace(/\s+/g, '');
  if (Object.hasOwn(NAMED, s)) return NAMED[s] as string;
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  const rgb = /^rgba?\((\d+),(\d+),(\d+)(?:,(?:1|1\.0+|100%))?\)$/.exec(s);
  if (rgb) {
    const hx = (x: string | undefined): string => Math.min(255, Number(x)).toString(16).padStart(2, '0');
    return `#${hx(rgb[1])}${hx(rgb[2])}${hx(rgb[3])}`;
  }
  return s;
}

interface StyleVerdict {
  hide: boolean;
  vis?: boolean;
  font?: boolean;
  color?: boolean;
}

function judgeStyle(style: string): StyleVerdict {
  const s = parseStyle(style);
  const get = (p: string): string | undefined => s.get(p);
  const out: StyleVerdict = { hide: false };

  const display = get('display');
  if (display === 'none') out.hide = true;
  if (get('content-visibility') === 'hidden') out.hide = true;

  const opacity = get('opacity');
  if (opacity !== undefined && alphaIsZero(opacity)) out.hide = true;

  const overflowHidden = ['overflow', 'overflow-x', 'overflow-y'].some((p) => {
    const v = get(p);
    return v !== undefined && /^(?:hidden|clip)\b/.test(v);
  });
  const tinyW = isTiny(get('width')) || isTiny(get('max-width'));
  const tinyH = isTiny(get('height')) || isTiny(get('max-height'));
  if ((tinyW || tinyH) && overflowHidden) out.hide = true;
  if (tinyW && tinyH) out.hide = true;

  const clip = get('clip');
  if (clip !== undefined && /rect\(/.test(clip)) {
    const nums = clip.match(/-?\d*\.?\d+/g) ?? [];
    if (nums.every((x) => Math.abs(parseFloat(x)) <= 1)) out.hide = true;
  }
  const clipPath = get('clip-path');
  if (clipPath !== undefined) {
    const inset = /inset\(\s*(\d+(?:\.\d+)?)%/.exec(clipPath);
    if (inset && parseFloat(inset[1] as string) >= 50) out.hide = true;
    if (/circle\(\s*0(?:px|%)?\s*[)a]/.test(clipPath)) out.hide = true;
  }

  const position = get('position');
  if (position !== undefined && /^(?:absolute|fixed|relative|sticky)$/.test(position)) {
    if (['left', 'top', 'right', 'bottom', 'inset'].some((p) => isFarNegative(get(p)))) out.hide = true;
  }
  if (isFarNegative(get('margin-left')) || isFarNegative(get('margin-top')) || isFarNegative(get('text-indent'))) {
    out.hide = true;
  }
  const transform = get('transform');
  if (transform !== undefined) {
    if (/scale[xy]?\(\s*(?:0+(?:\.0*)?|\.0+)\s*[,)]/.test(transform)) out.hide = true;
    const tr = /translate(?:x|y|3d)?\(\s*(-?[\d.]+(?:px|em|rem|%)?)/.exec(transform);
    if (tr && isFarNegative(tr[1])) out.hide = true;
  }

  const visibility = get('visibility');
  if (visibility === 'hidden' || visibility === 'collapse') out.vis = true;
  else if (visibility === 'visible') out.vis = false;

  const fontSize = get('font-size');
  if (fontSize !== undefined && parseLength(fontSize)) out.font = isTiny(fontSize);
  const font = get('font');
  if (font !== undefined && /(?:^|\s)0(?:px|em|rem|pt|%)?\s*(?:\/|\s|$)/.test(font)) out.font = true;

  const color = get('color');
  if (color !== undefined) {
    const bg = get('background-color') ?? get('background');
    out.color = transparentColor(color) || (bg !== undefined && normalizeColor(bg) === normalizeColor(color));
  }
  return out;
}

function numericAttr(el: P5Element, name: string): number | null {
  const v = attr(el, name);
  if (v === undefined) return null;
  const n = parseFloat(v);
  return Number.isNaN(n) ? null : n;
}

/** A tracking pixel: an image drawn at one pixel or less. */
function isPixel(el: P5Element, style: Map<string, string> | null): boolean {
  const w = numericAttr(el, 'width');
  const h = numericAttr(el, 'height');
  if ((w !== null && w <= 1 && h !== null && h <= 1) || w === 0 || h === 0) return true;
  if (style && isTiny(style.get('width')) && isTiny(style.get('height'))) return true;
  return false;
}

/**
 * Classifies one element. `html`, `head` and `body` are never treated as hidden: pages
 * often hide the body until a script reveals it, and the gateway runs no scripts.
 */
export function classify(el: P5Element): Classified {
  const tag = el.tagName;
  if (tag === 'html' || tag === 'body' || tag === 'head') return NONE;
  if (CODE_TAGS.has(tag)) return CODE;
  if (SKIP_TAGS.has(tag)) return SKIP;
  if (el.attrs.length === 0) return NONE;

  if (hasAttr(el, 'hidden')) return CODE;
  const ariaHidden = attr(el, 'aria-hidden');
  if (ariaHidden !== undefined && ariaHidden.trim().toLowerCase() === 'true') return CODE;
  if (tag === 'dialog' && !hasAttr(el, 'open')) return CODE;
  const styleAttr = attr(el, 'style');
  if (tag === 'img' && isPixel(el, styleAttr ? parseStyle(styleAttr) : null)) return CODE;

  const classes = tokens(el, 'class');
  if (classes.length > 0) {
    let responsive = false;
    let hides = false;
    for (const c of classes) {
      if (HIDING_CLASSES.has(c)) return CODE;
      if (RESPONSIVE_HIDING_CLASSES.has(c)) hides = true;
      else if (RESPONSIVE_SHOW.test(c)) responsive = true;
    }
    if (hides && !responsive) return CODE;
  }
  if (isAd(el)) return CODE;

  if (styleAttr === undefined) return NONE;
  const v = judgeStyle(styleAttr);
  if (v.hide) return CODE;
  if (v.vis === undefined && v.font === undefined && v.color === undefined) return NONE;
  return { drop: DROP_NONE, vis: v.vis, font: v.font, color: v.color };
}

// ---------------------------------------------------------------------------
// Page chrome
// ---------------------------------------------------------------------------

export type ChromeKind = 'nav' | 'header' | 'footer' | 'sidebar' | 'other';

const NAV_NAMES = new Set([
  'nav',
  'navbar',
  'nav-bar',
  'navigation',
  'main-nav',
  'site-nav',
  'menu',
  'main-menu',
  'site-menu',
  'menubar',
  'breadcrumb',
  'breadcrumbs',
  'topnav',
  'top-nav',
  'subnav',
  'sub-nav',
  'sidenav',
  'toc',
  'table-of-contents',
]);
const HEADER_NAMES = new Set(['header', 'site-header', 'masthead', 'topbar', 'top-bar']);
const FOOTER_NAMES = new Set(['footer', 'site-footer', 'page-footer', 'colophon']);
const SIDEBAR_NAMES = new Set(['sidebar', 'side-bar', 'widget-area', 'widgets']);
const OTHER_NAMES = new Set([
  'cookie',
  'cookies',
  'cookie-banner',
  'cookie-notice',
  'cookie-consent',
  'consent',
  'gdpr',
  'newsletter',
  'newsletter-signup',
  'popup',
  'modal',
  'overlay',
  'social',
  'social-links',
  'share',
  'sharing',
  'share-buttons',
  'skip-link',
  'skip-links',
  'skiplink',
  'feedback',
  'page-feedback',
  'related-posts',
  'paywall',
]);

/** Navigation landmark: `<nav>` or role=navigation. */
export function isNavLandmark(el: P5Element): boolean {
  return el.tagName === 'nav' || hasRole(el, 'navigation');
}

/**
 * Chrome by landmark: header and footer (banner, contentinfo) count only outside
 * sectioning content, as in HTML-AAM; `aside` and role=complementary always.
 */
export function landmarkKind(el: P5Element, inSectioning: boolean): ChromeKind | null {
  if (isNavLandmark(el)) return 'nav';
  const tag = el.tagName;
  if ((tag === 'header' && !inSectioning) || hasRole(el, 'banner')) return 'header';
  if ((tag === 'footer' && !inSectioning) || hasRole(el, 'contentinfo')) return 'footer';
  if (tag === 'aside' || hasRole(el, 'complementary')) return 'sidebar';
  if (hasRole(el, 'dialog') || hasRole(el, 'alertdialog')) return 'other';
  return null;
}

/** Chrome by class or id, used only when the page marks no main content at all. */
export function heuristicChromeKind(el: P5Element): ChromeKind | null {
  const names = tokens(el, 'class');
  const id = attr(el, 'id');
  if (id !== undefined) names.push(id.toLowerCase());
  for (const n of names) {
    if (NAV_NAMES.has(n)) return 'nav';
    if (HEADER_NAMES.has(n)) return 'header';
    if (FOOTER_NAMES.has(n)) return 'footer';
    if (SIDEBAR_NAMES.has(n)) return 'sidebar';
    if (OTHER_NAMES.has(n)) return 'other';
  }
  return null;
}
