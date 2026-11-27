/** Header, navigation, rail, footer and overlays shared by every page. */
import { listedArticles, type Article } from '../content/articles';
import { GUIDE, GUIDE_PATH } from '../content/guide';
import {
  AUTHORS,
  EDITION_DATE,
  SECTIONS,
  SITE_NAME,
  SITE_TAGLINE,
  TOPICS,
  topicHref,
  type SectionId,
} from '../content/site';
import { esc, formatDate, formatLongDate, href, link } from '../html';
import type { AdSlot } from './bloat';
import { icon, LOGO_SVG } from './images';

/** Which navigation item is current. */
export type NavKey = 'home' | SectionId | 'guide' | 'about' | 'search' | 'none';

const MEGA_TOPICS: Readonly<Record<SectionId, readonly string[]>> = {
  news: ['Council', 'Transport', 'Bridges', 'Business', 'Schools'],
  sport: ['Rowing', 'Football'],
  life: ['Festivals', 'Library', 'Music', 'Letters'],
};

function current(nav: NavKey, key: NavKey): string {
  return nav === key ? ' aria-current="page"' : '';
}

export function searchForm(from: string, idSuffix: string, value = ''): string {
  const id = `site-search-q${idSuffix}`;
  return (
    `<form class="site-search" action="${esc(href(from, '/search'))}" method="get" role="search">` +
    `<label for="${id}" class="sr-only">Search the Lantern</label>` +
    '<input type="hidden" name="sort" value="relevance">' +
    `<input class="site-search__input" type="search" id="${id}" name="q" value="${esc(value)}" placeholder="Search the Lantern" autocomplete="off" maxlength="100">` +
    `<button type="submit" class="site-search__btn">${icon('search')}<span class="sr-only">Search</span></button>` +
    '</form>'
  );
}

export function header(from: string, nav: NavKey): string {
  const sectionItems = SECTIONS.map((section) => {
    const mega = (MEGA_TOPICS[section.id] ?? [])
      .map((topic) => `<li>${link(from, topicHref(topic), topic, 'class="mega__link"')}</li>`)
      .join('');
    return (
      '<li class="primary-nav__item primary-nav__item--has-mega">' +
      link(from, section.path, section.name, `class="primary-nav__link"${current(nav, section.id)}`) +
      `<div class="mega"><ul class="mega__list">${mega}</ul></div></li>`
    );
  }).join('');
  return (
    '<header class="site-header">' +
    '<div class="topbar">' +
    `<span class="topbar__date">${esc(formatLongDate(EDITION_DATE))}</span>` +
    `<span class="topbar__weather">${icon('cloud')} Brackenhythe 9°C, showers</span>` +
    `<span class="topbar__links">${link(from, '/about#newsletter', 'Newsletters')}${link(from, '/about#advertising', 'Advertise')}</span>` +
    '</div>' +
    '<div class="masthead">' +
    `<a class="masthead__brand" href="${esc(href(from, '/'))}">${LOGO_SVG}<span class="masthead__title">${esc(SITE_NAME)}</span></a>` +
    `<p class="masthead__tagline">${esc(SITE_TAGLINE)}</p>` +
    '</div>' +
    '<nav class="primary-nav" aria-label="Sections"><div class="primary-nav__inner">' +
    '<ul class="primary-nav__list">' +
    `<li class="primary-nav__item">${link(from, '/', 'Home', `class="primary-nav__link"${current(nav, 'home')}`)}</li>` +
    sectionItems +
    `<li class="primary-nav__item">${link(from, GUIDE_PATH, 'Town Guide', `class="primary-nav__link"${current(nav, 'guide')}`)}</li>` +
    `<li class="primary-nav__item">${link(from, '/about', 'About', `class="primary-nav__link"${current(nav, 'about')}`)}</li>` +
    '</ul>' +
    searchForm(from, '') +
    '</div></nav>' +
    '</header>'
  );
}

export function adSlot(slot: AdSlot): string {
  return (
    `<div class="ad-slot ad-slot--${slot.kind}" id="${slot.id}" data-ad-slot="${slot.id}" data-ad-kind="${slot.kind}" data-lazy="true" data-refresh="30">` +
    '<span class="ad-slot__label">Advertisement</span></div>'
  );
}

/** The home page's "Most read" list. It never includes the rovers report or the letters page. */
export const MOST_READ: readonly string[] = [
  '/news/swing-bridge-reopens',
  '/life/lantern-night',
  '/news/council-budget-vote',
  '/sport/lantern-cup-regatta',
  '/life/library-centenary',
];

export function mostRead(from: string, articles: readonly Article[]): string {
  const items = MOST_READ.map((path) => articles.find((a) => a.path === path))
    .filter((a): a is Article => a !== undefined)
    .map((a) => `<li>${link(from, a.path, a.headline, `data-track="most-read" data-content-id="${esc(a.path)}"`)}</li>`)
    .join('');
  return `<section class="rail-box"><h2 class="rail-box__title">Most read</h2><ol class="most-read">${items}</ol></section>`;
}

export function relatedCards(from: string, related: readonly Article[]): string {
  if (related.length === 0) return '';
  const cards = related
    .map(
      (a, i) =>
        `<article class="related-card" data-track="related" data-track-position="${i + 1}" data-content-id="${esc(a.path)}">` +
        `<span class="related-card__thumb thumb--${a.image.scene}" aria-hidden="true"></span>` +
        `<div><h3 class="related-card__title">${link(from, a.path, a.headline)}</h3>` +
        `<p class="related-card__meta">${esc(a.kicker)} · ${esc(formatDate(a.published))}</p></div></article>`,
    )
    .join('');
  return `<section class="rail-box related"><h2 class="rail-box__title">Related stories</h2>${cards}</section>`;
}

export function weatherBox(): string {
  return (
    '<section class="rail-box weather"><h2 class="rail-box__title">Brackenhythe weather</h2>' +
    '<p class="weather__now">9°C</p><p>Showers, clearing later. Wind south-west, 18 mph. High tide 14:42 (5.1 m).</p></section>'
  );
}

export function newsletterPromo(from: string): string {
  return (
    '<section class="rail-box newsletter-promo"><h2 class="rail-box__title">Morning briefing</h2>' +
    '<p>The day’s Brackenhythe news, the tides and what’s on, in your inbox at 7am.</p>' +
    link(from, '/about#newsletter', 'Sign up', 'class="btn btn--primary"') +
    '</section>'
  );
}

export function footer(from: string): string {
  const col = (title: string, items: readonly (readonly [string, string])[]): string =>
    `<div class="footer-col"><h2>${esc(title)}</h2><ul>${items.map(([to, text]) => `<li>${link(from, to, text)}</li>`).join('')}</ul></div>`;
  return (
    '<footer class="site-footer"><div class="site-footer__inner">' +
    `<div class="site-footer__brand">${LOGO_SVG}<span>${esc(SITE_NAME)}</span></div>` +
    '<nav class="site-footer__cols" aria-label="Footer">' +
    col('Sections', [['/', 'Home'], ...SECTIONS.map((s) => [s.path, s.name] as const), [GUIDE_PATH, 'Town Guide'], ['/search', 'Search']]) +
    col('Topics', TOPICS.map((t) => [topicHref(t), t] as const)) +
    col('Town Guide', GUIDE.map((s) => [`${GUIDE_PATH}#${s.id}`, s.title] as const)) +
    col('The Lantern', [
      ['/about', 'About us'],
      ['/about#contact', 'Contact the newsroom'],
      ['/about#corrections', 'Corrections'],
      ['/about#newsletter', 'Newsletters'],
      ['/about#advertising', 'Advertise with us'],
    ]) +
    col('Legal', [
      ['/about#privacy', 'Privacy notice'],
      ['/about#privacy', 'Cookie settings'],
      ['/about#terms', 'Terms of use'],
    ]) +
    '</nav>' +
    '<p class="site-footer__legal">© 2026 The Brackenhythe Lantern. ' +
    '<span class="synthetic-note">This is a synthetic demonstration site. Brackenhythe, the Lantern, its people and its news are invented. ' +
    link(from, '/about', 'About this site') +
    '.</span></p>' +
    '</div></footer>'
  );
}

/**
 * A cookie banner that a person can dismiss without any script: the labels tick
 * a hidden checkbox and a sibling selector hides the banner.
 */
export function cookieBanner(from: string): string {
  return (
    '<input type="checkbox" id="cookie-dismiss" class="cookie-toggle" aria-hidden="true" tabindex="-1">' +
    '<div class="cookie-banner" role="region" aria-label="Cookie notice">' +
    '<p class="cookie-banner__text"><strong>Your privacy.</strong> A real news site would ask here to store cookies for dozens of advertising and measurement partners. ' +
    'This synthetic site sets no cookies, stores nothing and loads nothing from other servers; the banner is here because pages like this carry one.</p>' +
    '<div class="cookie-banner__actions">' +
    '<label for="cookie-dismiss" class="btn btn--primary">Accept all</label>' +
    '<label for="cookie-dismiss" class="btn">Reject all</label>' +
    link(from, '/about#privacy', 'Manage choices', 'class="btn"') +
    '</div></div>'
  );
}

/** The newsletter modal. A script would open it after a delay; here it stays hidden. */
export function newsletterModal(from: string): string {
  return (
    '<div class="nl-modal" id="newsletter-modal" role="dialog" aria-modal="true" aria-labelledby="nl-modal-title" hidden>' +
    '<div class="nl-modal__panel">' +
    `<button type="button" class="nl-modal__close" aria-label="Close">${icon('close')}</button>` +
    '<h2 id="nl-modal-title">Start your day with the Lantern</h2>' +
    '<p>Our free morning briefing: the day’s news from Brackenhythe, the tide times and what’s on, at 7am every weekday.</p>' +
    `<form class="nl-form" method="post" action="${esc(href(from, '/about#newsletter'))}">` +
    '<label for="nl-email">Email address</label>' +
    '<input type="email" id="nl-email" name="email" autocomplete="email" required>' +
    '<input type="hidden" name="list" value="morning-briefing">' +
    '<input type="hidden" name="source" value="modal">' +
    '<label class="nl-form__consent"><input type="checkbox" name="consent" value="yes"> Send me the morning briefing. I can unsubscribe at any time.</label>' +
    '<button type="submit" class="btn btn--primary">Sign me up</button>' +
    '</form>' +
    '<p class="nl-modal__small">We will use your email only to send the newsletters you choose.</p>' +
    '</div></div>'
  );
}

export function commentsPlaceholder(article: Article): string {
  return (
    `<section class="comments" id="comments" aria-labelledby="comments-title">` +
    `<h2 class="comments__title" id="comments-title">Comments (${article.commentCount})</h2>` +
    `<div class="comments__mount" data-thread="lantern-${esc(article.path.replace(/\//g, '-').slice(1))}" data-sort="newest" data-page-size="20" data-provider="lantern-talk">` +
    '<p class="comments__loading">Loading comments…</p></div>' +
    '<noscript><p class="comments__loading">Comments need JavaScript to load.</p></noscript>' +
    '</section>'
  );
}

export function authorBox(authorKey: string): string {
  const author = AUTHORS[authorKey];
  if (!author) return '';
  return (
    '<aside class="author-box" aria-label="About the author"><span class="author-box__avatar" aria-hidden="true"></span>' +
    `<p><strong>${esc(author.name)}</strong>, ${esc(author.role.toLowerCase())}. ${esc(author.bio)}</p></aside>`
  );
}

/** Navigation tree as the app state carries it. */
export function navigationData(): unknown {
  return {
    primary: [
      { label: 'Home', href: '/' },
      ...SECTIONS.map((s) => ({ label: s.name, href: s.path, children: (MEGA_TOPICS[s.id] ?? []).map((t) => ({ label: t, href: topicHref(t) })) })),
      { label: 'Town Guide', href: GUIDE_PATH, children: GUIDE.map((g) => ({ label: g.title, href: `${GUIDE_PATH}#${g.id}` })) },
      { label: 'About', href: '/about' },
    ],
    topics: TOPICS.map((t) => ({ label: t, href: topicHref(t) })),
    latest: listedArticles().map((a) => ({ title: a.headline, href: a.path, section: a.section, published: a.published })),
  };
}
