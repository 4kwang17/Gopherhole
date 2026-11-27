/**
 * The machinery an ad-supported article page carries besides its article:
 * consent-manager configuration, analytics and tag bootstrap, ad-slot
 * definitions, a serialized application state blob and a module registry.
 *
 * All of it is inert. Classic scripts only assign data to `window` properties
 * and define functions that are never called and would do nothing if they were.
 * The state blob is `application/json` and is never executed. Every vendor,
 * bidder and tag name is generated nonsense; every URL is on `example.invalid`.
 * The filler comes from a seeded generator, so it is identical on every call.
 */
import { INERT_ORIGIN } from '../content/site';
import { safeJson } from '../html';
import { createRng, type Rng } from '../rng';

const SYLLABLES = [
  'bar', 'quel', 'vos', 'tri', 'mon', 'dex', 'lum', 'zen', 'ora', 'pix', 'cal', 'ner', 'vin', 'tor', 'sel',
  'ari', 'bex', 'cor', 'dun', 'fal', 'gim', 'hol', 'jun', 'kel', 'lor', 'mur', 'nax', 'opi', 'pel', 'quo',
  'rin', 'sav', 'tul', 'ume', 'vey', 'wix', 'yor', 'zul', 'esk', 'ivo',
];
const VENDOR_SUFFIX = ['Metrics', 'Media', 'Signal', 'Labs', 'Audience', 'Exchange', 'Insight', 'Data', 'Reach', 'Adworks', 'Cloud', 'Pulse'];

/** Three nonsense syllables: chosen so that no generated name is a real company's. */
function nonsenseName(rng: Rng): string {
  const word = rng.pick(SYLLABLES) + rng.pick(SYLLABLES) + rng.pick(SYLLABLES);
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function vendorName(rng: Rng): string {
  return `${nonsenseName(rng)} ${rng.pick(VENDOR_SUFFIX)}`;
}

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

const PURPOSES = [
  ['Store and read small files on your device', 'Cookies, device identifiers or similar data may be stored on or read from your device.'],
  ['Choose basic adverts', 'Adverts can be chosen using limited data, such as the page you are reading and your approximate location.'],
  ['Build a profile for personalised adverts', 'Information about your activity on this site and others may be used to build a profile of your interests.'],
  ['Choose personalised adverts', 'Adverts may be chosen using a profile of your interests built from your activity.'],
  ['Build a profile for personalised content', 'Information about your activity may be used to build a profile for choosing articles.'],
  ['Choose personalised content', 'Articles and other content may be chosen using a profile of your interests.'],
  ['Measure advert performance', 'Whether and how adverts were shown and interacted with may be measured.'],
  ['Measure content performance', 'Whether and how articles were read and interacted with may be measured.'],
  ['Understand audiences through statistics', 'Reports may be generated from combined data about audiences.'],
  ['Develop and improve services', 'Data may be used to improve existing systems and build new ones.'],
  ['Use limited data to select content', 'Content may be chosen using limited data such as the page you are reading.'],
];
const SPECIAL_FEATURES = [
  ['Use precise location data', 'Your precise location, within about 500 metres, may be used.'],
  ['Actively scan device characteristics', 'Characteristics of your device may be read to distinguish it from others.'],
];

let consentCache: Map<number, string> | undefined;

/** Consent-manager configuration with `vendorCount` vendors. */
export function consentScript(vendorCount: number): string {
  consentCache ??= new Map();
  const hit = consentCache.get(vendorCount);
  if (hit !== undefined) return hit;
  const rng = createRng('consent');
  const vendors = [];
  for (let id = 1; id <= vendorCount; id++) {
    const name = vendorName(rng);
    const host = `${slug(name)}.example.invalid`;
    const purposes = PURPOSES.map((_, i) => i + 1).filter(() => rng.chance(0.45));
    vendors.push({
      id,
      name,
      purposes,
      legIntPurposes: PURPOSES.map((_, i) => i + 1).filter((p) => !purposes.includes(p) && rng.chance(0.2)),
      flexiblePurposes: purposes.filter(() => rng.chance(0.3)),
      specialFeatures: SPECIAL_FEATURES.map((_, i) => i + 1).filter(() => rng.chance(0.15)),
      policyUrl: `https://${host}/privacy`,
      deviceStorageDisclosureUrl: `https://${host}/device-storage.json`,
      cookieMaxAgeSeconds: rng.pick([0, 86400, 2592000, 31536000, 34128000]),
      usesCookies: rng.chance(0.85),
      cookieRefresh: rng.chance(0.5),
      usesNonCookieAccess: rng.chance(0.4),
      dataRetention: { stdRetention: rng.pick([30, 90, 180, 365, 395, 730]) },
      dataDeclaration: [1, 2, 3, 4, 5, 6, 7, 8].filter(() => rng.chance(0.5)),
    });
  }
  const config = {
    version: 4,
    policyVersion: 5,
    gdprApplies: true,
    language: 'en',
    publisherCountryCode: 'GB',
    cookie: { name: 'lantern_consent', maxAgeDays: 395, domain: '.lantern.example.invalid', sameSite: 'Lax' },
    ui: {
      title: 'We value your privacy',
      body: 'We and our partners store and access information on your device, such as cookies, and process personal data such as unique identifiers to personalise adverts and content, to measure them, and to develop our services.',
      acceptAll: 'Accept all',
      rejectAll: 'Reject all',
      manage: 'Manage choices',
      save: 'Save and exit',
      partners: `See our ${vendorCount} partners`,
      legitimateInterest: 'Legitimate interest',
      objectAll: 'Object to all',
      back: 'Back',
      on: 'On',
      off: 'Off',
      vendorsTitle: 'Our partners',
      purposesTitle: 'Purposes',
      featuresTitle: 'Special features',
    },
    purposes: PURPOSES.map(([name, description], i) => ({ id: i + 1, name, description })),
    specialFeatures: SPECIAL_FEATURES.map(([name, description], i) => ({ id: i + 1, name, description })),
    stacks: [
      { id: 1, name: 'Personalised adverts and measurement', purposes: [2, 3, 4, 7] },
      { id: 2, name: 'Personalised content and measurement', purposes: [5, 6, 8] },
      { id: 3, name: 'Audience research and development', purposes: [9, 10] },
    ],
    vendors,
    regulations: { gpp: { enabled: true, sections: ['uk', 'eu'] }, usp: { enabled: false } },
  };
  const out = `window.__lanternConsent=${safeJson(config)};window.__lanternConsentReady=function(){};`;
  consentCache.set(vendorCount, out);
  return out;
}

export interface PageInfo {
  readonly path: string;
  readonly pageType: string;
  readonly section: string;
  readonly title: string;
  readonly author?: string;
  readonly published?: string;
  readonly tags?: readonly string[];
  readonly wordCount?: number;
}

const TAG_TYPES = ['pageview', 'scroll-depth', 'engagement', 'heatmap', 'session-replay', 'conversion', 'remarketing', 'audience', 'attention', 'video'];

let tagBase: { tags: unknown[]; triggers: unknown[]; variables: unknown[] } | undefined;

function tagParts(): { tags: unknown[]; triggers: unknown[]; variables: unknown[] } {
  if (tagBase) return tagBase;
  const rng = createRng('tags');
  const triggers = [];
  for (let i = 1; i <= 18; i++) {
    triggers.push({
      id: `tr-${i}`,
      type: rng.pick(['pageview', 'dom-ready', 'click', 'scroll', 'visibility', 'timer', 'history-change']),
      filter: rng.chance(0.5) ? [{ variable: 'pageType', op: 'equals', value: rng.pick(['article', 'home', 'section', 'search']) }] : [],
      threshold: rng.pick([25, 50, 75, 90, 100]),
    });
  }
  const variables = [];
  for (let i = 1; i <= 36; i++) {
    variables.push({ id: `v-${i}`, name: `${rng.pick(['page', 'user', 'ad', 'content', 'session'])}.${rng.pick(['type', 'section', 'tags', 'author', 'status', 'depth', 'segment', 'variant'])}`, source: rng.pick(['dataLayer', 'meta', 'url', 'cookie', 'constant']), fallback: '' });
  }
  const tags = [];
  for (let i = 1; i <= 34; i++) {
    const vendor = vendorName(rng);
    tags.push({
      id: `tag-${rng.hex(6)}`,
      name: `${vendor} ${rng.pick(TAG_TYPES)}`,
      endpoint: `https://collect.${slug(vendor)}.example.invalid/v${rng.int(1, 4)}/e`,
      triggers: [`tr-${rng.int(1, 18)}`, `tr-${rng.int(1, 18)}`],
      consentPurposes: [rng.int(1, 11), rng.int(1, 11)],
      sampleRate: rng.pick([1, 0.5, 0.25, 0.1, 0.01]),
      fields: { account: `${rng.hex(4)}-${rng.hex(8)}`, version: `${rng.int(1, 9)}.${rng.int(0, 30)}.${rng.int(0, 99)}`, batch: rng.int(1, 50) },
    });
  }
  tagBase = { tags, triggers, variables };
  return tagBase;
}

/** Analytics and tag-manager bootstrap: a data layer and tag definitions. */
export function tagScript(page: PageInfo): string {
  const { tags, triggers, variables } = tagParts();
  const dataLayer = [
    { event: 'page_meta', page: { path: page.path, type: page.pageType, section: page.section, title: page.title, author: page.author ?? null, published: page.published ?? null, tags: page.tags ?? [], wordCount: page.wordCount ?? 0 } },
    { event: 'user_meta', user: { status: 'anonymous', subscriber: false, segment: [] } },
    { event: 'consent_default', consent: { ads: 'denied', analytics: 'denied', personalisation: 'denied' } },
  ];
  const config = { container: 'LTN-4F7Q2', version: '2026.11.3', debug: false, dataLayer, triggers, variables, tags };
  return `window.__lanternTags=${safeJson(config)};window.__lanternTag=function(){};`;
}

const SLOT_SIZES: Readonly<Record<string, readonly (readonly [number, number])[]>> = {
  leaderboard: [[970, 250], [970, 90], [728, 90], [320, 100]],
  inline: [[300, 250], [336, 280], [320, 480]],
  mpu: [[300, 250], [300, 600]],
  halfpage: [[300, 600], [160, 600]],
};

export interface AdSlot {
  readonly id: string;
  readonly kind: keyof typeof SLOT_SIZES;
}

/** Ad-slot definitions and header-bidding configuration for the slots on the page. */
export function adScript(slots: readonly AdSlot[], page: PageInfo): string {
  const rng = createRng(`ads:${page.pageType}:${page.section}`);
  const bidders: string[] = [];
  for (let i = 0; i < 9; i++) bidders.push(nonsenseName(rng).toLowerCase());
  const config = {
    network: '0000',
    lazyLoad: { fetchMarginPercent: 200, renderMarginPercent: 100, mobileScaling: 2 },
    refresh: { enabled: true, seconds: 30, maxRefreshes: 5, onlyWhenVisible: true },
    targeting: { section: page.section, pageType: page.pageType, tags: page.tags ?? [], kw: (page.tags ?? []).map(slug), env: 'prod' },
    slots: slots.map((slot) => ({
      id: slot.id,
      path: `/0000/lantern/${page.section}/${page.pageType}/${slot.id}`,
      sizes: SLOT_SIZES[slot.kind],
      sizeMapping: [
        { viewport: [1024, 0], sizes: SLOT_SIZES[slot.kind] },
        { viewport: [768, 0], sizes: (SLOT_SIZES[slot.kind] ?? []).slice(1) },
        { viewport: [0, 0], sizes: (SLOT_SIZES[slot.kind] ?? []).slice(-1) },
      ],
      targeting: { pos: slot.id, kind: slot.kind },
      bids: bidders.slice(0, rng.int(4, 9)).map((bidder) => ({ bidder, params: { placement: rng.int(100000, 999999), site: rng.hex(8) } })),
    })),
    bidders: bidders.map((code) => ({ code, endpoint: `https://bid.${code}.example.invalid/openrtb2/auction`, timeoutMs: rng.pick([800, 1000, 1200, 1500]), userSync: { iframe: false, pixel: rng.chance(0.5) } })),
    priceGranularity: { buckets: [{ precision: 2, min: 0, max: 5, increment: 0.05 }, { precision: 2, min: 5, max: 10, increment: 0.1 }, { precision: 2, min: 10, max: 20, increment: 0.5 }] },
    supplyChain: { ver: '1.0', complete: 1, nodes: [{ asi: 'lantern.example.invalid', sid: '0000', hp: 1 }] },
  };
  return `window.__lanternAds=${safeJson(config)};window.__lanternAdsReady=function(){};`;
}

const I18N_AREAS = ['nav', 'article', 'comments', 'newsletter', 'account', 'paywall', 'search', 'consent', 'share', 'alerts', 'weather', 'puzzles', 'events', 'video', 'podcast', 'footer', 'header', 'error', 'onboarding', 'profile'];
const I18N_ELEMENTS = ['title', 'label', 'cta', 'hint', 'error', 'empty', 'loading', 'success', 'tooltip', 'placeholder', 'aria', 'badge'];
const I18N_STATES = ['default', 'hover', 'active', 'disabled', 'mobile', 'desktop', 'short', 'long'];
const I18N_VERBS = ['Sign in to', 'Subscribe to', 'Save', 'Share', 'Read', 'Follow', 'Hide', 'Show', 'Manage', 'Update', 'Remove', 'Report', 'Turn on', 'Turn off', 'Try'];
const I18N_OBJECTS = ['this article', 'your newsletter preferences', 'the morning briefing', 'comments', 'your saved stories', 'notifications', 'this author', 'the puzzle archive', 'local alerts', 'your account', 'the weather forecast', 'live updates', 'the events calendar', 'the podcast', 'your reading history'];
const I18N_SUFFIXES = ['', ' now', ' for free', ' in one tap', ' at any time', ' from your settings', ' on this device', ' later'];

let i18nCache: Record<string, string> | undefined;

function i18n(): Record<string, string> {
  if (i18nCache) return i18nCache;
  const rng = createRng('i18n');
  const out: Record<string, string> = {};
  let guard = 0;
  while (Object.keys(out).length < 420 && guard++ < 10000) {
    const key = `${rng.pick(I18N_AREAS)}.${rng.pick(I18N_ELEMENTS)}.${rng.pick(I18N_STATES)}`;
    out[key] ??= `${rng.pick(I18N_VERBS)} ${rng.pick(I18N_OBJECTS)}${rng.pick(I18N_SUFFIXES)}`;
  }
  i18nCache = out;
  return out;
}

const FLAG_FEATURES = ['lazy_images', 'sticky_header', 'infinite_scroll', 'dark_mode', 'live_blog', 'audio_player', 'reading_progress', 'save_for_later', 'push_prompt', 'smart_banner', 'related_v2', 'comments_v3', 'paywall_soft', 'consent_v4', 'ad_refresh', 'video_autoplay', 'font_swap', 'prefetch_links', 'edge_cache', 'web_vitals'];

let flagCache: { flags: Record<string, boolean>; experiments: unknown[] } | undefined;

function flagsAndExperiments(): { flags: Record<string, boolean>; experiments: unknown[] } {
  if (flagCache) return flagCache;
  const rng = createRng('flags');
  const flags: Record<string, boolean> = {};
  let guard = 0;
  while (Object.keys(flags).length < 160 && guard++ < 10000) {
    flags[`${rng.pick(I18N_AREAS)}_${rng.pick(FLAG_FEATURES)}`] = rng.chance(0.5);
  }
  const experiments = [];
  for (let i = 0; i < 18; i++) {
    experiments.push({
      id: `exp-${rng.hex(8)}`,
      name: `${rng.pick(I18N_AREAS)} ${rng.pick(FLAG_FEATURES).replace(/_/g, ' ')}`,
      allocation: rng.pick([0.05, 0.1, 0.2, 0.5, 1]),
      variants: [
        { id: 'control', weight: 50 },
        { id: `b-${rng.hex(4)}`, weight: 50 },
      ],
      assigned: null,
    });
  }
  flagCache = { flags, experiments };
  return flagCache;
}

/** The serialized application state, the way a server-rendered single-page app ships it. */
export function stateScript(props: Record<string, unknown>, options: { readonly rich: boolean }): string {
  const { flags, experiments } = flagsAndExperiments();
  const state = {
    buildId: 'lantern-web-2026.11.3-7f3c2a1',
    runtimeConfig: {
      apiBase: `${INERT_ORIGIN}/api/v3`,
      imageBase: 'https://images.lantern.example.invalid',
      commentsBase: 'https://comments.lantern.example.invalid',
      release: '2026.11.3',
      region: 'eu-west',
    },
    props: {
      pageProps: {
        ...props,
        ...(options.rich ? { flags, experiments, i18n: { locale: 'en-GB', messages: i18n() } } : { flags }),
      },
    },
  };
  return `<script id="__LANTERN_STATE__" type="application/json">${safeJson(state)}</script>`;
}

let moduleCache: string | undefined;

/**
 * A registry of minified-looking modules. The functions are pure arithmetic on
 * their arguments and nothing ever calls them.
 */
export function moduleScript(): string {
  if (moduleCache !== undefined) return moduleCache;
  const rng = createRng('modules');
  const parts: string[] = [];
  for (let i = 0; i < 220; i++) {
    const a = rng.int(3, 997);
    const b = rng.int(3, 997);
    const shape = rng.int(0, 3);
    let body: string;
    if (shape === 0) body = `var r=e|0,o=t|0;return(r*${a}+o)^${b}`;
    else if (shape === 1) body = `var r=0;for(var o=0;o<(e|0)%${a};o++)r=r*31+o^${b};return r`;
    else if (shape === 2) body = `return{id:${a},v:"${rng.hex(8)}",k:[${a},${b},${rng.int(0, 99)}],f:function(n){return n+${b}}}`;
    else body = `var r=String(e||"");return r.length>${a % 40}?r.slice(0,${a % 40}):r+"${rng.hex(6)}"`;
    parts.push(`"${rng.hex(4)}${i.toString(36)}":function(e,t,n){"use strict";${body}}`);
  }
  moduleCache = `window.__lanternModules={${parts.join(',')}};window.__lanternBoot=function(){};`;
  return moduleCache;
}

/** JSON-LD block. */
export function jsonLd(data: unknown): string {
  return `<script type="application/ld+json">${safeJson(data)}</script>`;
}
