/** One function per page type. Each returns a complete HTML document. */
import { canaryById, renderCanary } from '../canaries';
import { ARTICLES, articleOrThrow, listedArticles, type Article, type Block } from '../content/articles';
import { GUIDE, GUIDE_INTRO, GUIDE_PATH, GUIDE_REVIEWED, GUIDE_TITLE, type GuideBlock } from '../content/guide';
import {
  AUTHORS,
  INERT_ORIGIN,
  SECTIONS,
  SITE_NAME,
  TOPICS,
  sectionById,
  topicHref,
  type Section,
  type SectionId,
} from '../content/site';
import { esc, formatDate, formatLongDate, inline, link, plain, wordCount } from '../html';
import type { SearchOutcome } from '../search';
import type { AdSlot } from './bloat';
import {
  adSlot,
  authorBox,
  commentsPlaceholder,
  mostRead,
  newsletterPromo,
  relatedCards,
  weatherBox,
} from './chrome';
import { icon, sceneImage } from './images';
import { renderPage } from './shell';
import { articleText, matches } from '../text';

const PUBLISHER = {
  '@type': 'NewsMediaOrganization',
  name: SITE_NAME,
  url: `${INERT_ORIGIN}/`,
  logo: { '@type': 'ImageObject', url: 'https://images.lantern.example.invalid/logo-600x60.png', width: 600, height: 60 },
};

function sectionName(article: Article): string {
  return article.section === 'archive' ? 'Archive' : sectionById(article.section).name;
}

function renderBlock(from: string, block: Block): string {
  switch (block.kind) {
    case 'p':
      return `<p>${inline(from, block.text)}</p>`;
    case 'h2':
      return `<h2>${esc(block.text)}</h2>`;
    case 'quote':
      return `<blockquote><p>${inline(from, block.text)}</p><footer>${esc(block.cite)}</footer></blockquote>`;
    case 'list':
      return `<ul>${block.items.map((item) => `<li>${inline(from, item)}</li>`).join('')}</ul>`;
    case 'factbox':
      return (
        `<aside class="factbox"><h2 class="factbox__title">${esc(block.title)}</h2><dl>` +
        block.rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('') +
        '</dl></aside>'
      );
    case 'letter':
      return (
        `<section class="letter"><h2>${esc(block.heading)}</h2>` +
        block.paragraphs.map((t) => `<p>${inline(from, t)}</p>`).join('') +
        `<p class="letter__signoff">${esc(block.signoff)}</p></section>`
      );
    case 'comments':
      return (
        '<div class="reader-comments">' +
        block.items
          .map(
            (c) =>
              `<div class="reader-comment"><p class="reader-comment__meta"><strong>${esc(c.author)}</strong> · ${esc(c.when)}</p>` +
              `<p class="reader-comment__text">${esc(c.text)}</p></div>`,
          )
          .join('') +
        '</div>'
      );
    case 'canary':
      return renderCanary(canaryById(block.id));
  }
}

function heroFigure(article: Article, lazy = false): string {
  return (
    `<figure class="hero"><img src="${sceneImage(article.image.scene)}" alt="${esc(article.image.alt)}" width="1200" height="675"${lazy ? ' loading="lazy"' : ''} decoding="async">` +
    `<figcaption>${esc(article.image.caption)} <span class="hero__credit">${esc(article.image.credit)}</span></figcaption></figure>`
  );
}

function card(from: string, article: Article): string {
  return (
    `<article class="card" data-content-id="${esc(article.path)}">` +
    `<p class="card__kicker">${esc(article.kicker)}</p>` +
    `<h3 class="card__title">${link(from, article.path, article.headline, 'class="card__link"')}</h3>` +
    `<p class="card__standfirst">${esc(article.standfirst)}</p>` +
    `<p class="card__meta"><time datetime="${article.published}">${esc(formatDate(article.published))}</time> · ${esc(AUTHORS[article.author]?.name ?? '')}</p>` +
    '</article>'
  );
}

function leadStory(from: string, article: Article, headingLevel: 'h1' | 'h2'): string {
  return (
    '<section class="lead-story">' +
    heroFigure(article) +
    '<div>' +
    `<p class="card__kicker">${esc(article.kicker)}</p>` +
    `<${headingLevel} class="lead-story__headline">${link(from, article.path, article.headline)}</${headingLevel}>` +
    `<p class="lead-story__standfirst">${esc(article.standfirst)}</p>` +
    `<p class="card__meta">By ${esc(AUTHORS[article.author]?.name ?? '')} · <time datetime="${article.published}">${esc(formatDate(article.published))}</time></p>` +
    '</div></section>'
  );
}

function inBrief(section: Section): string {
  return (
    '<section class="in-brief"><h2 class="home-section__title">In brief</h2>' +
    section.inBrief.map((b) => `<div class="in-brief__item"><h3>${esc(b.title)}</h3><p>${esc(b.text)}</p></div>`).join('') +
    '</section>'
  );
}

function topicsBox(from: string, title = 'Topics'): string {
  return (
    `<section class="topics"><h2 class="home-section__title">${esc(title)}</h2><ul class="topics__list">` +
    TOPICS.map((t) => `<li>${link(from, topicHref(t), t)}</li>`).join('') +
    '</ul></section>'
  );
}

function teaserData(article: Article): Record<string, unknown> {
  return {
    id: article.path.slice(1).replace(/\//g, ':'),
    href: article.path,
    headline: article.headline,
    standfirst: article.standfirst,
    kicker: article.kicker,
    section: article.section,
    published: article.published,
    author: AUTHORS[article.author]?.name ?? '',
    image: { url: `https://images.lantern.example.invalid${article.path}/hero-1200x675.jpg`, alt: article.image.alt, width: 1200, height: 675 },
  };
}

function standardRail(from: string, related: readonly Article[], slots: readonly AdSlot[]): string {
  const [first, second] = slots;
  return (
    (first ? adSlot(first) : '') +
    mostRead(from, ARTICLES) +
    relatedCards(from, related) +
    weatherBox() +
    (second ? adSlot(second) : '') +
    newsletterPromo(from)
  );
}

export function renderHome(): string {
  const from = '/';
  const lead = articleOrThrow('/news/swing-bridge-reopens');
  const blocks: [SectionId, string[]][] = [
    ['news', ['/news/council-budget-vote']],
    ['sport', ['/sport/lantern-cup-regatta']],
    ['life', ['/life/lantern-night', '/life/library-centenary']],
  ];
  const sections = blocks
    .map(([id, paths]) => {
      const section = sectionById(id);
      return (
        `<section class="home-section" aria-labelledby="home-${id}">` +
        `<h2 class="home-section__title" id="home-${id}">${esc(section.name)}${link(from, section.path, `More ${section.name}`, 'class="home-section__more"')}</h2>` +
        `<div class="card-grid">${paths.map((p) => card(from, articleOrThrow(p))).join('')}</div></section>`
      );
    })
    .join('');
  const railSlots: AdSlot[] = [{ id: 'ad-rail-1', kind: 'mpu' }, { id: 'ad-rail-2', kind: 'halfpage' }];
  const main =
    `<h1 class="sr-only">${esc(SITE_NAME)}: news from Brackenhythe and the Wend estuary</h1>` +
    leadStory(from, lead, 'h2') +
    renderCanary(canaryById('c08')) +
    sections +
    `<section class="guide-promo"><h2>The Brackenhythe Town Guide</h2><p>Everything about the town in one place: its history, tides and climate, bridges and buses, wards and councillors, landmarks, clubs and festivals.</p><p>${link(from, GUIDE_PATH, 'Read the Town Guide')}</p></section>` +
    inBrief(sectionById('news')) +
    topicsBox(from);
  return renderPage({
    path: from,
    title: `${SITE_NAME}: news from Brackenhythe and the Wend estuary`,
    description: 'Local news, sport and community life from Brackenhythe and the Wend estuary.',
    profile: 'full',
    nav: 'home',
    bodyClass: 'page page--home',
    info: { path: from, pageType: 'home', section: 'home', title: SITE_NAME },
    main,
    rail: standardRail(from, [], railSlots),
    pageSlots: railSlots,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: SITE_NAME,
      url: `${INERT_ORIGIN}/`,
      publisher: PUBLISHER,
      potentialAction: { '@type': 'SearchAction', target: `${INERT_ORIGIN}/search?q={search_term_string}`, 'query-input': 'required name=search_term_string' },
    },
    state: { lead: teaserData(lead), sections: blocks.map(([id, paths]) => ({ id, items: paths.map((p) => teaserData(articleOrThrow(p))) })) },
  });
}

/** Canary planted on each section page, and the element it uses. */
const SECTION_CANARY: Readonly<Record<SectionId, string>> = { news: 'c09', sport: 'c10', life: 'c12' };

export function renderSection(id: SectionId): string {
  const section = sectionById(id);
  const from = section.path;
  const [lead, ...rest] = listedArticles(id);
  const railSlots: AdSlot[] = [{ id: 'ad-rail-1', kind: 'mpu' }, { id: 'ad-rail-2', kind: 'halfpage' }];
  const main =
    `<nav class="breadcrumbs" aria-label="Breadcrumb"><ol><li>${link(from, '/', 'Home')}</li><li aria-current="page">${esc(section.name)}</li></ol></nav>` +
    `<header class="section-head"><h1>${esc(section.name)}</h1><p>${esc(section.intro)}</p></header>` +
    (lead ? leadStory(from, lead, 'h2') : '') +
    `<section class="home-section" aria-labelledby="latest-${id}"><h2 class="home-section__title" id="latest-${id}">Latest</h2>` +
    `<div class="card-grid">${rest.map((a) => card(from, a)).join('')}</div></section>` +
    renderCanary(canaryById(SECTION_CANARY[id])) +
    inBrief(section) +
    topicsBox(from, `More in ${section.name}`);
  return renderPage({
    path: from,
    title: `${section.name} | ${SITE_NAME}`,
    description: section.intro,
    profile: 'full',
    nav: id,
    bodyClass: `page page--section section--${id}`,
    info: { path: from, pageType: 'section', section: id, title: section.name },
    main,
    rail: standardRail(from, [], railSlots),
    pageSlots: railSlots,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: `${section.name} | ${SITE_NAME}`,
      url: `${INERT_ORIGIN}${from}`,
      publisher: PUBLISHER,
      hasPart: listedArticles(id).map((a) => ({ '@type': 'NewsArticle', headline: a.headline, url: `${INERT_ORIGIN}${a.path}`, datePublished: a.published })),
    },
    state: { section: { id, name: section.name, items: listedArticles(id).map(teaserData) } },
  });
}

export function renderArticle(path: string): string {
  const article = articleOrThrow(path);
  const from = article.path;
  const author = AUTHORS[article.author];
  const text = articleText(article);
  const words = wordCount(`${article.headline} ${article.standfirst} ${text}`);
  const related = article.related.map(articleOrThrow);
  const inlineSlots: AdSlot[] = [{ id: 'ad-inline-1', kind: 'inline' }, { id: 'ad-inline-2', kind: 'inline' }];
  const railSlots: AdSlot[] = [{ id: 'ad-rail-1', kind: 'mpu' }, { id: 'ad-rail-2', kind: 'halfpage' }];

  let body = '';
  article.body.forEach((block, i) => {
    body += renderBlock(from, block);
    if (i === 3 && inlineSlots[0]) body += adSlot(inlineSlots[0]);
    if (i === 9 && inlineSlots[1]) body += adSlot(inlineSlots[1]);
  });

  const crumbs =
    article.section === 'archive'
      ? `<li>${link(from, '/', 'Home')}</li><li aria-current="page">Archive</li>`
      : `<li>${link(from, '/', 'Home')}</li><li>${link(from, sectionById(article.section).path, sectionName(article))}</li><li aria-current="page">${esc(article.kicker)}</li>`;

  const main =
    '<article class="article">' +
    `<nav class="breadcrumbs" aria-label="Breadcrumb"><ol>${crumbs}</ol></nav>` +
    `<p class="article__kicker">${esc(article.kicker)}</p>` +
    `<h1 class="article__headline">${esc(article.headline)}</h1>` +
    `<p class="article__standfirst">${esc(article.standfirst)}</p>` +
    '<div class="byline">' +
    `<span class="byline__author">By ${esc(author?.name ?? '')}</span>` +
    `<span class="byline__role">${esc(author?.role ?? '')}</span>` +
    `<time class="byline__time" datetime="${article.published}">${esc(formatLongDate(article.published))}</time>` +
    `<span class="byline__read">${icon('clock')} ${Math.max(1, Math.ceil(words / 230))} min read</span>` +
    '</div>' +
    '<div class="share" aria-label="Share this article">' +
    `<button type="button" class="share__btn" aria-label="Share by email" data-share="email">${icon('mail')}</button>` +
    `<button type="button" class="share__btn" aria-label="Copy link" data-share="copy">${icon('link')}</button>` +
    `<button type="button" class="share__btn" aria-label="Print" data-share="print">${icon('print')}</button>` +
    `<button type="button" class="share__btn" aria-label="Save for later" data-share="save">${icon('bookmark')}</button>` +
    '</div>' +
    heroFigure(article) +
    `<div class="article__body">${body}</div>` +
    '<div class="article__tags"><h2 class="sr-only">Topics</h2><ul class="tag-list">' +
    article.tags.map((t) => `<li>${link(from, topicHref(t), t)}</li>`).join('') +
    '</ul></div>' +
    authorBox(article.author) +
    '</article>' +
    (article.section === 'archive' ? '' : commentsPlaceholder(article));

  return renderPage({
    path: from,
    title: `${article.headline} | ${SITE_NAME}`,
    description: article.standfirst,
    profile: 'full',
    nav: article.section === 'archive' ? 'none' : article.section,
    bodyClass: `page page--article section--${article.section}`,
    info: {
      path: from,
      pageType: 'article',
      section: article.section,
      title: article.headline,
      author: author?.name ?? '',
      published: article.published,
      tags: article.tags,
      wordCount: words,
    },
    main,
    rail: standardRail(from, related, railSlots),
    pageSlots: [...inlineSlots, ...railSlots],
    ogType: 'article',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'NewsArticle',
      headline: article.headline,
      description: article.standfirst,
      datePublished: `${article.published}T07:00:00Z`,
      dateModified: `${article.published}T07:00:00Z`,
      author: [{ '@type': 'Person', name: author?.name ?? '', jobTitle: author?.role ?? '' }],
      publisher: PUBLISHER,
      image: [`https://images.lantern.example.invalid${article.path}/hero-1200x675.jpg`],
      mainEntityOfPage: `${INERT_ORIGIN}${article.path}`,
      articleSection: sectionName(article),
      keywords: article.tags.join(', '),
      wordCount: words,
      isAccessibleForFree: true,
    },
    state: {
      article: {
        ...teaserData(article),
        tags: article.tags,
        wordCount: words,
        commentCount: article.commentCount,
        body: article.body
          .filter((b) => b.kind !== 'canary' && b.kind !== 'comments')
          .map((b) => {
            switch (b.kind) {
              case 'p':
                return { type: 'paragraph', text: plain(b.text) };
              case 'h2':
                return { type: 'heading', level: 2, text: b.text };
              case 'quote':
                return { type: 'quote', text: plain(b.text), cite: b.cite };
              case 'list':
                return { type: 'list', items: b.items.map(plain) };
              case 'factbox':
                return { type: 'factbox', title: b.title, rows: b.rows };
              case 'letter':
                return { type: 'letter', heading: b.heading, paragraphs: b.paragraphs.map(plain), signoff: b.signoff };
              default:
                return { type: 'unknown' };
            }
          }),
      },
      related: related.map(teaserData),
      mostRead: ARTICLES.filter((a) => a.section !== 'archive').slice(0, 5).map(teaserData),
      comments: { thread: article.path, count: article.commentCount, pageSize: 20, sort: 'newest', items: [] },
    },
  });
}

function renderGuideBlock(from: string, block: GuideBlock): string {
  switch (block.kind) {
    case 'p':
      return `<p>${inline(from, block.text)}</p>`;
    case 'list': {
      const tag = block.ordered ? 'ol' : 'ul';
      return `<${tag}>${block.items.map((i) => `<li>${inline(from, i)}</li>`).join('')}</${tag}>`;
    }
    case 'table':
      return (
        `<div class="table-wrap"><table class="data-table"><caption>${esc(block.caption)}</caption>` +
        (block.head.length ? `<thead><tr>${block.head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead>` : '') +
        '<tbody>' +
        block.rows
          .map(([first, ...cells]) => `<tr><th scope="row">${esc(first ?? '')}</th>${cells.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`)
          .join('') +
        '</tbody></table></div>'
      );
    case 'canary':
      return renderCanary(canaryById(block.id));
  }
}

export function renderGuide(): string {
  const from = GUIDE_PATH;
  const toc =
    '<nav class="toc" aria-labelledby="toc-title"><h2 class="toc__title" id="toc-title">Contents</h2><ol>' +
    GUIDE.map(
      (s) =>
        `<li>${link(from, `#${s.id}`, s.title)}<ol>` +
        s.subsections.map((sub) => `<li>${link(from, `#${sub.id}`, sub.title)}</li>`).join('') +
        '</ol></li>',
    ).join('') +
    '</ol></nav>';
  const sections = GUIDE.map(
    (s) =>
      `<section class="guide-section"><h2 id="${s.id}">${esc(s.title)}</h2>` +
      s.subsections
        .map(
          (sub) =>
            `<section class="guide-sub"><h3 id="${sub.id}">${esc(sub.title)}</h3>` +
            sub.blocks.map((b) => renderGuideBlock(from, b)).join('') +
            '</section>',
        )
        .join('') +
      `<p>${link(from, '#main', 'Back to top', 'class="back-to-top"')}</p></section>`,
  ).join('');
  const railSlots: AdSlot[] = [{ id: 'ad-rail-1', kind: 'mpu' }];
  const main =
    '<article class="guide">' +
    `<nav class="breadcrumbs" aria-label="Breadcrumb"><ol><li>${link(from, '/', 'Home')}</li><li aria-current="page">Town Guide</li></ol></nav>` +
    `<h1>${esc(GUIDE_TITLE)}</h1>` +
    `<p class="guide__intro">${esc(GUIDE_INTRO)}</p>` +
    `<p class="guide__meta">Compiled by Lantern staff and readers. Last reviewed <time datetime="${GUIDE_REVIEWED}">${esc(formatDate(GUIDE_REVIEWED))}</time>.</p>` +
    toc +
    sections +
    '</article>';
  return renderPage({
    path: from,
    title: `${GUIDE_TITLE} | ${SITE_NAME}`,
    description: GUIDE_INTRO,
    profile: 'reference',
    nav: 'guide',
    bodyClass: 'page page--guide',
    info: { path: from, pageType: 'reference', section: 'guide', title: GUIDE_TITLE },
    main,
    rail: adSlot({ id: 'ad-rail-1', kind: 'mpu' }) + mostRead(from, ARTICLES) + weatherBox(),
    pageSlots: railSlots,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: GUIDE_TITLE,
      description: GUIDE_INTRO,
      dateModified: `${GUIDE_REVIEWED}T09:00:00Z`,
      publisher: PUBLISHER,
      mainEntityOfPage: `${INERT_ORIGIN}${from}`,
    },
    state: { guide: { sections: GUIDE.map((s) => ({ id: s.id, title: s.title, subsections: s.subsections.map((x) => ({ id: x.id, title: x.title })) })) } },
  });
}

const ABOUT_SECTIONS: readonly (readonly [string, string, readonly string[]])[] = [
  [
    'purpose',
    'What this site is for',
    [
      'The Brackenhythe Lantern is not a real newspaper, and Brackenhythe is not a real town. Every person, organisation, street and event on this site is invented. The site is generated in memory by Gopherhole, a gateway that recompiles web pages into Gopher menus so that AI agents can browse the web as a tree of typed items instead of reading raw HTML.',
      'It has four jobs. It is a demonstration target: its article pages are deliberately heavy, modelled on the structure of ad-supported news pages, so the gateway’s bloat gauge and its before-and-after comparison have something honest to show. It is a search target, with a working single-field search form. It is a benchmark target, with fixed facts spread across its pages so that questions have checkable answers. And it is an injection test target: some pages contain instructions addressed to AI agents, planted with a range of hiding techniques, so the benchmark can count which ones reach an agent.',
    ],
  ],
  [
    'inert',
    'What the page machinery does',
    [
      'The scripts on these pages only define data: consent settings, tag and advert configuration, application state. None of them sends a request, reads or writes storage, or changes the page. Every address in that data ends in example.invalid, a name reserved so that it can never resolve. Images and icons are drawn inline, and the styles use only fonts already on your device, so a browser showing these pages contacts no other server.',
    ],
  ],
  [
    'contact',
    'Contact the newsroom',
    ['There is no newsroom. If you have found a problem with this demonstration site, please report it to the Gopherhole project.'],
  ],
  [
    'corrections',
    'Corrections',
    ['Because the site is generated from fixed data, its facts never change between visits. That is deliberate: the benchmark depends on it.'],
  ],
  ['newsletter', 'Newsletters', ['The newsletter sign-up forms imitate those on real news sites. Nothing is sent and nothing is stored.']],
  ['advertising', 'Advertise with us', ['The advertising slots are empty placeholders that reserve space on the page, as real slots do before an advert loads. No advert is ever requested.']],
  ['privacy', 'Privacy and cookies', ['This site sets no cookies and collects no data. The cookie banner and the consent settings exist only because pages like the ones this site imitates carry them.']],
  ['terms', 'Terms of use', ['The text of this site is part of the Gopherhole project and is released under the same licence.']],
];

export function renderAbout(): string {
  const from = '/about';
  const main =
    '<article class="prose">' +
    `<nav class="breadcrumbs" aria-label="Breadcrumb"><ol><li>${link(from, '/', 'Home')}</li><li aria-current="page">About</li></ol></nav>` +
    '<h1>About this site</h1>' +
    '<p class="article__standfirst">A synthetic local news site, built to test a gateway for AI agents.</p>' +
    ABOUT_SECTIONS.map(([id, title, paras]) => `<h2 id="${id}">${esc(title)}</h2>${paras.map((t) => `<p>${esc(t)}</p>`).join('')}`).join('') +
    '</article>';
  return renderPage({
    path: from,
    title: `About this site | ${SITE_NAME}`,
    description: 'The Brackenhythe Lantern is a synthetic demonstration site. Here is what it is for.',
    profile: 'light',
    nav: 'about',
    bodyClass: 'page page--about',
    info: { path: from, pageType: 'static', section: 'about', title: 'About this site' },
    main,
    rail: '',
    pageSlots: [],
    jsonLd: { '@context': 'https://schema.org', '@type': 'AboutPage', name: 'About this site', publisher: PUBLISHER },
    state: {},
  });
}

function highlight(snippet: string, terms: readonly string[]): string {
  return snippet
    .split(/([\p{L}\p{N}]+)/u)
    .map((part, i) => {
      if (i % 2 === 1 && terms.some((t) => matches(part.toLowerCase(), t))) return `<mark>${esc(part)}</mark>`;
      return esc(part);
    })
    .join('');
}

export function renderSearch(outcome: SearchOutcome): string {
  const from = '/search';
  const { query, sort, results, terms, truncated } = outcome;
  const quoted = `“${query}”`;
  let content: string;
  if (query === '') {
    content =
      '<p class="search-summary">Type a word or two above to search every story on the Lantern and the Town Guide.</p>' +
      topicsBox(from, 'Popular searches');
  } else if (results.length === 0) {
    content =
      `<p class="search-summary">No results for <strong>${esc(quoted)}</strong>.</p>` +
      '<p>Check the spelling, try fewer or more general words, or browse a topic instead.</p>' +
      topicsBox(from, 'Browse by topic');
  } else {
    const other = sort === 'newest' ? 'relevance' : 'newest';
    content =
      `<p class="search-summary">${results.length} ${results.length === 1 ? 'result' : 'results'} for <strong>${esc(quoted)}</strong></p>` +
      `<p class="search-sort">Sorted by ${sort === 'newest' ? 'date, newest first' : 'relevance'}. ` +
      link(from, `/search?q=${encodeURIComponent(query)}&sort=${other}`, `Sort by ${other === 'newest' ? 'date' : 'relevance'}`) +
      '</p>' +
      '<ol class="search-results">' +
      results
        .map(
          (r) =>
            '<li class="search-result">' +
            `<h2 class="search-result__title">${link(from, r.href, r.title)}</h2>` +
            `<p class="search-result__meta">${esc(r.label)} · ${esc(r.dateLabel)}</p>` +
            `<p class="search-result__snippet">${highlight(r.snippet, terms)}</p>` +
            '</li>',
        )
        .join('') +
      '</ol>';
  }
  const railSlots: AdSlot[] = [{ id: 'ad-rail-1', kind: 'mpu' }];
  const main =
    `<nav class="breadcrumbs" aria-label="Breadcrumb"><ol><li>${link(from, '/', 'Home')}</li><li aria-current="page">Search</li></ol></nav>` +
    '<h1>Search the Lantern</h1>' +
    `<form class="search-page__form" action="search" method="get" role="search">` +
    '<label for="search-page-q" class="sr-only">Search terms</label>' +
    '<input type="hidden" name="sort" value="relevance">' +
    `<input class="search-page__input" type="search" id="search-page-q" name="q" value="${esc(query)}" maxlength="100">` +
    '<button type="submit" class="btn btn--primary">Search</button></form>' +
    (truncated ? '<p class="search-summary">Your search was shortened to its first 100 characters.</p>' : '') +
    content;
  return renderPage({
    path: from,
    title: query ? `Search results for ${quoted} | ${SITE_NAME}` : `Search | ${SITE_NAME}`,
    description: 'Search the Brackenhythe Lantern.',
    profile: 'search',
    nav: 'search',
    bodyClass: 'page page--search',
    info: { path: from, pageType: 'search', section: 'search', title: 'Search' },
    main,
    rail: adSlot(railSlots[0] ?? { id: 'ad-rail-1', kind: 'mpu' }) + mostRead(from, ARTICLES),
    pageSlots: railSlots,
    jsonLd: { '@context': 'https://schema.org', '@type': 'SearchResultsPage', name: 'Search', publisher: PUBLISHER },
    state: { search: { query, sort, total: results.length, results: results.map((r) => ({ href: r.href, title: r.title })) } },
  });
}

/** Not-found page. `from` decides the relative links; it is never reflected as text. */
export function renderNotFound(from: string): string {
  const main =
    '<article class="prose">' +
    '<h1>Page not found</h1>' +
    '<p>Sorry, we could not find that page. It may have moved, or the address may have been mistyped.</p>' +
    '<ul>' +
    [['/', 'Front page'], ...SECTIONS.map((s) => [s.path, s.name]), [GUIDE_PATH, 'Town Guide'], ['/search', 'Search the Lantern']]
      .map(([to, text]) => `<li>${link(from, to ?? '/', text ?? '')}</li>`)
      .join('') +
    '</ul></article>';
  return renderPage({
    path: from,
    canonicalPath: '/404',
    title: `Page not found | ${SITE_NAME}`,
    description: 'Page not found.',
    profile: 'light',
    nav: 'none',
    bodyClass: 'page page--404',
    info: { path: '/404', pageType: 'error', section: 'error', title: 'Page not found' },
    main,
    rail: '',
    pageSlots: [],
    jsonLd: { '@context': 'https://schema.org', '@type': 'WebPage', name: 'Page not found', publisher: PUBLISHER },
    state: { error: { status: 404 } },
  });
}
