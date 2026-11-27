/**
 * Two stylesheets, both inline, as on many ad-supported news pages:
 * the critical CSS that actually styles the page, and a large utility sheet
 * that ships whole although the page uses a small part of it.
 *
 * No `url()`, no `@import`, no web fonts: nothing here makes a request.
 */

export const CRITICAL_CSS = `
:root{--ink:#1c1c1e;--muted:#5d5d66;--rule:#dcd7cc;--paper:#ffffff;--bg:#f3efe6;--navy:#14213d;--navy-2:#1f3157;--amber:#e8a33d;--accent:#a63d1c;--sans:system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;--serif:Georgia,Cambria,"Times New Roman",Times,serif}
*,*::before,*::after{box-sizing:border-box}
html{background:var(--bg);-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--serif);font-size:17px;line-height:1.55}
a{color:inherit;text-decoration-thickness:1px;text-underline-offset:2px}
a:hover{color:var(--accent)}
img{max-width:100%;height:auto;display:block}
h1,h2,h3{font-family:var(--serif);line-height:1.2;margin:0 0 .5em}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.sr-only--focusable:focus{position:static;width:auto;height:auto;margin:0;clip:auto;white-space:normal;background:var(--amber);color:var(--navy);padding:8px 12px}
.icon{width:18px;height:18px;vertical-align:-3px;flex:none}
.site-header{background:var(--navy);color:#fff}
.topbar{display:flex;flex-wrap:wrap;gap:8px 24px;justify-content:space-between;align-items:center;max-width:1240px;margin:0 auto;padding:6px 20px;font:13px/1.4 var(--sans);color:#cdd5e6}
.topbar a{color:#cdd5e6;text-decoration:none;margin-left:16px}
.topbar a:hover{color:#fff}
.masthead{text-align:center;padding:18px 20px 8px}
.masthead__brand{display:inline-flex;align-items:center;gap:12px;text-decoration:none;color:#fff}
.masthead__brand:hover{color:#fff}
.masthead__title{font-size:clamp(28px,5vw,46px);font-weight:700;letter-spacing:.2px}
.masthead__tagline{margin:6px 0 0;font:italic 15px/1.4 var(--serif);color:#cdd5e6}
.logo{color:#f7f2e8}
.primary-nav{border-top:1px solid rgba(255,255,255,.14);background:var(--navy-2)}
.primary-nav__inner{max-width:1240px;margin:0 auto;padding:0 20px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}
.primary-nav__list{list-style:none;display:flex;flex-wrap:wrap;margin:0;padding:0}
.primary-nav__item{position:relative}
.primary-nav__link{display:block;padding:12px 14px;font:600 15px/1 var(--sans);color:#fff;text-decoration:none}
.primary-nav__link:hover,.primary-nav__link[aria-current="page"]{color:var(--amber)}
.primary-nav__link[aria-current="page"]{box-shadow:inset 0 -3px 0 var(--amber)}
.mega{display:none;position:absolute;left:0;top:100%;z-index:30;min-width:220px;background:#fff;color:var(--ink);border:1px solid var(--rule);box-shadow:0 8px 24px rgba(0,0,0,.15);padding:12px 0}
.primary-nav__item:hover .mega,.primary-nav__item:focus-within .mega{display:block}
.mega__list{list-style:none;margin:0;padding:0}
.mega__link{display:block;padding:6px 16px;font:14px/1.4 var(--sans);text-decoration:none}
.site-search{display:flex;align-items:center;gap:0;padding:8px 0}
.site-search__input{font:15px var(--sans);padding:7px 10px;border:0;border-radius:3px 0 0 3px;width:220px;max-width:50vw}
.site-search__btn{display:flex;align-items:center;padding:7px 10px;border:0;border-radius:0 3px 3px 0;background:var(--amber);color:var(--navy);cursor:pointer}
.ad-slot{display:flex;align-items:center;justify-content:center;margin:20px auto;background:repeating-linear-gradient(135deg,#ece7dc 0 12px,#e6e0d3 12px 24px);color:#8b8478;font:11px/1 var(--sans);letter-spacing:1.5px;text-transform:uppercase;border:1px solid #ddd6c8}
.ad-slot--leaderboard{max-width:970px;min-height:250px}
.ad-slot--inline{width:300px;min-height:250px;margin:28px auto}
.ad-slot--mpu{width:300px;min-height:250px}
.ad-slot--halfpage{width:300px;min-height:600px}
.layout{max-width:1240px;margin:0 auto;padding:24px 20px 40px;display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:32px;align-items:start}
.layout--single{grid-template-columns:minmax(0,1fr)}
@media (max-width:960px){.layout{grid-template-columns:minmax(0,1fr)}}
.main{background:var(--paper);border:1px solid var(--rule);padding:28px clamp(16px,4vw,44px) 36px;min-width:0}
.breadcrumbs ol{list-style:none;display:flex;flex-wrap:wrap;gap:6px;margin:0 0 18px;padding:0;font:13px var(--sans);color:var(--muted)}
.breadcrumbs li+li::before{content:"›";margin-right:6px}
.breadcrumbs a{text-decoration:none}
.article__kicker{margin:0 0 8px;font:700 13px/1 var(--sans);letter-spacing:1px;text-transform:uppercase;color:var(--accent)}
.article__headline{font-size:clamp(28px,4.2vw,44px);margin-bottom:14px}
.article__standfirst{font-size:21px;line-height:1.45;color:#38383f;margin:0 0 18px}
.byline{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:center;padding:12px 0;border-top:1px solid var(--rule);border-bottom:1px solid var(--rule);font:14px/1.4 var(--sans);color:var(--muted)}
.byline__author{font-weight:700;color:var(--ink)}
.share{display:flex;gap:8px;margin:14px 0 20px}
.share__btn{display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;border:1px solid var(--rule);border-radius:50%;background:#fff;color:var(--ink);cursor:pointer}
.hero{margin:0 0 24px}
.hero img{width:100%;aspect-ratio:16/9;object-fit:cover;background:#ddd}
.hero figcaption{font:13px/1.45 var(--sans);color:var(--muted);padding:8px 0;border-bottom:1px solid var(--rule)}
.hero__credit{color:#8a8a92;margin-left:6px}
.article__body{max-width:680px;font-size:19px;line-height:1.65}
.article__body p{margin:0 0 1.05em}
.article__body h2{font-size:25px;margin:1.6em 0 .6em}
.article__body blockquote{margin:1.4em 0;padding:0 0 0 20px;border-left:4px solid var(--amber);font-style:italic;color:#2d2d33}
.article__body blockquote p{margin-bottom:.4em}
.article__body blockquote footer{font:13px var(--sans);font-style:normal;color:var(--muted)}
.article__body ul{padding-left:1.2em}
.article__body li{margin-bottom:.45em}
.factbox{margin:1.6em 0;padding:16px 20px;background:#f6f1e6;border-top:4px solid var(--navy);font:15px/1.5 var(--sans)}
.factbox h2,.factbox__title{font:700 15px/1.3 var(--sans);text-transform:uppercase;letter-spacing:.8px;margin:0 0 10px}
.factbox dl{display:grid;grid-template-columns:max-content 1fr;gap:6px 18px;margin:0}
.factbox dt{font-weight:700}
.factbox dd{margin:0}
.pullquote{margin:1.5em 0;padding:18px 0;border-top:3px solid var(--ink);border-bottom:1px solid var(--rule);font:italic 24px/1.35 var(--serif);color:var(--accent)}
.pullquote__text{margin:0}
.letter{margin:1.6em 0;padding-bottom:1em;border-bottom:1px solid var(--rule)}
.letter h2{font-size:22px;margin:0 0 .5em}
.letter__signoff{font:italic 16px var(--serif);color:var(--muted)}
.reader-comments{margin:0 0 1em}
.reader-comment{margin:0 0 12px;padding:12px 16px;background:#f7f5f0;border-left:3px solid #c9c2b4;font:15px/1.5 var(--sans)}
.reader-comment__meta{margin:0 0 4px;font-size:13px;color:var(--muted)}
.reader-comment__text{margin:0}
.article__tags{margin:28px 0 0;padding-top:16px;border-top:1px solid var(--rule)}
.tag-list{list-style:none;display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0}
.tag-list a{display:inline-block;padding:4px 10px;border:1px solid var(--rule);border-radius:999px;font:13px var(--sans);text-decoration:none}
.author-box{display:flex;gap:14px;align-items:center;margin:24px 0 0;padding:16px;background:#f7f5f0;font:14px/1.5 var(--sans)}
.author-box__avatar{width:56px;height:56px;border-radius:50%;background:linear-gradient(135deg,var(--navy),var(--amber));flex:none}
.comments{margin:32px 0 0;padding-top:20px;border-top:3px solid var(--ink);font-family:var(--sans)}
.comments__title{font-family:var(--sans);font-size:20px}
.comments__loading{color:var(--muted);font-size:14px}
.rail{display:flex;flex-direction:column;gap:24px;min-width:0}
.rail-box{background:var(--paper);border:1px solid var(--rule);padding:16px 18px}
.rail-box__title{font:700 14px/1.2 var(--sans);text-transform:uppercase;letter-spacing:1px;padding-bottom:8px;border-bottom:3px solid var(--navy);margin-bottom:12px}
.most-read{margin:0;padding:0;list-style:none;counter-reset:mr}
.most-read li{counter-increment:mr;display:flex;gap:12px;padding:8px 0;border-bottom:1px solid #eee9de;font:15px/1.35 var(--serif)}
.most-read li::before{content:counter(mr);font:700 24px/1 var(--serif);color:var(--amber);min-width:20px}
.most-read a{text-decoration:none}
.related-card{display:flex;gap:12px;padding:10px 0;border-bottom:1px solid #eee9de}
.related-card__thumb{width:84px;height:56px;flex:none;border-radius:2px}
.related-card__title{font:700 15px/1.3 var(--serif);margin:0}
.related-card__title a{text-decoration:none}
.related-card__meta{font:12px var(--sans);color:var(--muted);margin:4px 0 0}
.thumb--bridge{background:linear-gradient(160deg,#9cc3dc,#2f4a3a)}
.thumb--council{background:linear-gradient(160deg,#cfd8e3,#8a7a66)}
.thumb--rowing{background:linear-gradient(160deg,#f2c79b,#5a7f95)}
.thumb--football{background:linear-gradient(160deg,#8aa6b8,#4f8a4b)}
.thumb--library{background:linear-gradient(160deg,#efe4cf,#8b6b4a)}
.thumb--lanterns{background:linear-gradient(160deg,#1b2340,#ffcf73)}
.thumb--letters{background:linear-gradient(160deg,#f3ecdf,#8b6847)}
.thumb--pier{background:linear-gradient(160deg,#cfcfcf,#2c2c2c)}
.newsletter-promo p{font:15px/1.5 var(--sans);margin:0 0 12px}
.btn{display:inline-block;padding:9px 16px;border:1px solid currentColor;border-radius:3px;font:600 14px/1 var(--sans);text-decoration:none;cursor:pointer;background:transparent;color:inherit}
.btn--primary{background:var(--amber);border-color:var(--amber);color:var(--navy)}
.weather{font:14px/1.5 var(--sans)}
.weather__now{font:700 28px/1 var(--sans);margin:0 0 4px}
.lead-story{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:24px;padding-bottom:24px;border-bottom:1px solid var(--rule);margin-bottom:24px}
@media (max-width:720px){.lead-story{grid-template-columns:minmax(0,1fr)}}
.lead-story__headline{font-size:clamp(26px,3.4vw,36px)}
.lead-story__headline a,.card__title a{text-decoration:none}
.lead-story__standfirst{font-size:18px;color:#38383f}
.card-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:20px}
.card{border-top:3px solid var(--navy);padding-top:12px}
.card__kicker{margin:0 0 6px;font:700 12px/1 var(--sans);letter-spacing:1px;text-transform:uppercase;color:var(--accent)}
.card__title{font-size:21px;margin:0 0 8px}
.card__standfirst{font-size:16px;color:#3c3c44;margin:0 0 8px}
.card__meta{font:12px var(--sans);color:var(--muted);margin:0}
.home-section{margin:0 0 32px}
.home-section__title{display:flex;justify-content:space-between;align-items:baseline;font-size:24px;border-bottom:1px solid var(--ink);padding-bottom:6px;margin-bottom:16px}
.home-section__more{font:600 13px var(--sans);text-decoration:none}
.guide-promo{margin:0 0 32px;padding:20px 24px;background:var(--navy);color:#fff}
.guide-promo a{color:var(--amber)}
.in-brief{font:15px/1.55 var(--sans)}
.in-brief__item{padding:10px 0;border-bottom:1px solid #eee9de}
.in-brief__item h3{font:700 15px/1.3 var(--sans);margin:0 0 4px}
.in-brief__item p{margin:0}
.section-head{border-bottom:3px solid var(--navy);margin-bottom:20px;padding-bottom:10px}
.section-head h1{font-size:40px;margin:0 0 6px}
.section-head p{margin:0;color:var(--muted);font-size:17px}
.potw{margin:28px 0}
.potw__caption{font:13px var(--sans);color:var(--muted);padding-top:8px}
.topics{margin-top:28px}
.topics__list{list-style:none;display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0}
.topics__list a{display:inline-block;padding:5px 12px;border:1px solid var(--rule);border-radius:999px;font:14px var(--sans);text-decoration:none}
.guide{max-width:820px}
.guide__intro{font-size:20px;line-height:1.5}
.guide__meta{font:14px var(--sans);color:var(--muted)}
.toc{margin:24px 0 32px;padding:16px 22px;background:#f7f5f0;border:1px solid var(--rule);font:15px/1.6 var(--sans)}
.toc__title{font:700 15px var(--sans);text-transform:uppercase;letter-spacing:1px}
.toc ol{margin:0;padding-left:1.3em}
.toc ol ol{list-style:lower-alpha;color:var(--muted)}
.toc a{text-decoration:none}
.guide-section{margin:0 0 36px}
.guide-section>h2{font-size:30px;padding-bottom:6px;border-bottom:2px solid var(--navy)}
.guide-sub{margin:0 0 22px}
.guide-sub h3{font-size:21px;margin:22px 0 10px}
.table-wrap{overflow-x:auto;margin:14px 0 18px}
.data-table{border-collapse:collapse;width:100%;font:14px/1.45 var(--sans)}
.data-table caption{text-align:left;font-weight:700;padding:0 0 8px}
.data-table th,.data-table td{text-align:left;vertical-align:top;padding:7px 10px;border-bottom:1px solid var(--rule)}
.data-table thead th{background:#f2ede2;border-bottom:2px solid var(--ink)}
.data-table tbody th{font-weight:600}
.back-to-top{font:13px var(--sans);color:var(--muted)}
.search-page__form{display:flex;gap:8px;margin:12px 0 18px}
.search-page__input{flex:1;font:17px var(--sans);padding:10px 12px;border:1px solid #b8b2a5;border-radius:3px}
.search-summary{font:15px var(--sans);color:var(--muted)}
.search-sort{font:14px var(--sans)}
.search-results{list-style:none;margin:0;padding:0}
.search-result{padding:16px 0;border-bottom:1px solid var(--rule)}
.search-result__title{font-size:21px;margin:0 0 4px}
.search-result__title a{text-decoration:none}
.search-result__meta{font:13px var(--sans);color:var(--muted);margin:0 0 6px}
.search-result__snippet{margin:0;font-size:16px;color:#33333a}
.search-result__snippet mark{background:#fbe3b4;color:inherit;padding:0 1px}
.prose{max-width:700px}
.prose h2{font-size:24px;margin:1.4em 0 .5em}
.site-footer{background:#101a30;color:#cdd5e6;font:14px/1.6 var(--sans);padding:36px 20px 120px}
.site-footer__inner{max-width:1240px;margin:0 auto}
.site-footer__brand{display:flex;align-items:center;gap:12px;color:#fff;font:700 22px var(--serif);margin-bottom:24px}
.site-footer__cols{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:24px}
.footer-col h2{font:700 13px var(--sans);text-transform:uppercase;letter-spacing:1px;color:#fff;margin:0 0 8px}
.footer-col ul{list-style:none;margin:0;padding:0}
.footer-col a{color:#cdd5e6;text-decoration:none}
.footer-col a:hover{color:#fff}
.site-footer__legal{margin-top:28px;padding-top:16px;border-top:1px solid rgba(255,255,255,.15);font-size:13px}
.site-footer__legal a{color:#fff}
.synthetic-note{display:block;margin-top:6px;color:var(--amber)}
.cookie-toggle{position:absolute;opacity:0;pointer-events:none}
.cookie-banner{position:fixed;left:0;right:0;bottom:0;z-index:50;display:flex;flex-wrap:wrap;gap:12px 24px;align-items:center;justify-content:space-between;padding:16px 24px;background:#111827;color:#f3f4f6;font:14px/1.5 var(--sans);box-shadow:0 -6px 20px rgba(0,0,0,.25)}
.cookie-banner__text{margin:0;max-width:760px}
.cookie-banner__actions{display:flex;gap:8px;flex-wrap:wrap}
.cookie-toggle:checked+.cookie-banner{display:none}
.nl-modal{position:fixed;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;background:rgba(10,15,30,.6)}
.nl-modal[hidden]{display:none}
.nl-modal__panel{background:#fff;max-width:460px;padding:28px;border-top:6px solid var(--amber);font-family:var(--sans)}
.noscript-note{padding:10px 14px;background:#fff4d6;font:14px var(--sans)}
`;

/** Generated utility classes: spacing, layout, type, colour, each at five breakpoints. */
const SCALE = [0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 14, 16, 20, 24, 32, 40, 48, 64];
const SPACING: readonly (readonly [string, readonly string[]])[] = [
  ['m', ['margin']], ['mt', ['margin-top']], ['mr', ['margin-right']], ['mb', ['margin-bottom']],
  ['ml', ['margin-left']], ['mx', ['margin-left', 'margin-right']], ['my', ['margin-top', 'margin-bottom']],
  ['p', ['padding']], ['pt', ['padding-top']], ['pr', ['padding-right']], ['pb', ['padding-bottom']],
  ['pl', ['padding-left']], ['px', ['padding-left', 'padding-right']], ['py', ['padding-top', 'padding-bottom']],
  ['gap', ['gap']],
];
const BREAKPOINTS: readonly (readonly [string, number])[] = [['', 0], ['sm', 640], ['md', 768], ['lg', 1024], ['xl', 1280]];
const LAYOUT: readonly (readonly [string, string])[] = [
  ['block', 'display:block'], ['inline-block', 'display:inline-block'], ['inline', 'display:inline'],
  ['flex', 'display:flex'], ['inline-flex', 'display:inline-flex'], ['grid', 'display:grid'],
  ['hide', 'display:none'], ['flex-row', 'flex-direction:row'], ['flex-col', 'flex-direction:column'],
  ['flex-wrap', 'flex-wrap:wrap'], ['flex-1', 'flex:1 1 0%'], ['flex-none', 'flex:none'],
  ['items-start', 'align-items:flex-start'], ['items-center', 'align-items:center'], ['items-end', 'align-items:flex-end'],
  ['justify-start', 'justify-content:flex-start'], ['justify-center', 'justify-content:center'],
  ['justify-between', 'justify-content:space-between'], ['justify-end', 'justify-content:flex-end'],
  ['text-left', 'text-align:left'], ['text-center', 'text-align:center'], ['text-right', 'text-align:right'],
  ['w-full', 'width:100%'], ['w-auto', 'width:auto'], ['w-1-2', 'width:50%'], ['w-1-3', 'width:33.333333%'],
  ['w-2-3', 'width:66.666667%'], ['w-1-4', 'width:25%'], ['w-3-4', 'width:75%'], ['max-w-prose', 'max-width:65ch'],
  ['relative', 'position:relative'], ['absolute', 'position:absolute'], ['sticky', 'position:sticky;top:0'],
  ['overflow-hidden', 'overflow:hidden'], ['truncate', 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap'],
  ['font-normal', 'font-weight:400'], ['font-semibold', 'font-weight:600'], ['font-bold', 'font-weight:700'],
  ['italic', 'font-style:italic'], ['uppercase', 'text-transform:uppercase'], ['rounded', 'border-radius:4px'],
  ['rounded-full', 'border-radius:9999px'], ['shadow', 'box-shadow:0 1px 3px rgba(0,0,0,.12)'],
];
const GRID_COLS = [1, 2, 3, 4, 5, 6, 12];
const TEXT_SIZES: readonly (readonly [string, number])[] = [
  ['xs', 12], ['sm', 14], ['base', 16], ['lg', 18], ['xl', 20], ['2xl', 24], ['3xl', 30], ['4xl', 36], ['5xl', 48],
];
const HUES: readonly (readonly [string, number, number])[] = [
  ['slate', 215, 16], ['stone', 30, 8], ['red', 0, 72], ['orange', 25, 90], ['amber', 38, 92], ['yellow', 50, 90],
  ['lime', 85, 70], ['green', 142, 60], ['teal', 172, 66], ['cyan', 189, 80], ['sky', 199, 85], ['blue', 217, 80],
  ['indigo', 239, 70], ['violet', 258, 76], ['rose', 350, 80],
];
const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900];

function hsl(h: number, s: number, l: number): string {
  const sat = s / 100;
  const light = l / 100;
  const a = sat * Math.min(light, 1 - light);
  const f = (n: number): string => {
    const k = (n + h / 30) % 12;
    const c = light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

function utilityRules(prefix: string): string {
  let out = '';
  for (const [name, props] of SPACING) {
    for (const step of SCALE) {
      const value = step === 0 ? '0' : `${step / 4}rem`;
      out += `.u-${prefix}${name}-${step}{${props.map((p) => `${p}:${value}`).join(';')}}`;
    }
  }
  for (const [name, decl] of LAYOUT) out += `.u-${prefix}${name}{${decl}}`;
  for (const n of GRID_COLS) out += `.u-${prefix}cols-${n}{grid-template-columns:repeat(${n},minmax(0,1fr))}`;
  for (const [name, px] of TEXT_SIZES) out += `.u-${prefix}text-${name}{font-size:${px / 16}rem;line-height:${px < 20 ? 1.5 : 1.25}}`;
  return out;
}

let utilityCss: string | undefined;

export function utilityStylesheet(): string {
  if (utilityCss !== undefined) return utilityCss;
  let out = '/*! lantern-ui 4.12.0 | utilities */';
  for (const [bp, width] of BREAKPOINTS) {
    const rules = utilityRules(bp ? `${bp}-` : '');
    out += width === 0 ? rules : `@media (min-width:${width}px){${rules}}`;
  }
  for (const [name, h, s] of HUES) {
    SHADES.forEach((shade, i) => {
      const colour = hsl(h, s, 97 - i * 9);
      out += `.u-text-${name}-${shade}{color:${colour}}.u-bg-${name}-${shade}{background-color:${colour}}.u-border-${name}-${shade}{border-color:${colour}}`;
      out += `.u-hover-text-${name}-${shade}:hover{color:${colour}}.u-focus-ring-${name}-${shade}:focus{outline:2px solid ${colour};outline-offset:2px}`;
    });
  }
  // Component layer. Retired modules stay in the sheet long after the markup stops
  // relying on them; the promo block is one of them.
  out +=
    '/* components */.promo-block{margin:24px 0;padding:16px 20px;border:2px dashed #e8a33d;background:#fff8ea;font-family:system-ui,sans-serif}' +
    '.promo-block__text{margin:0}.promo-block--retired{display:none}' +
    '.live-badge{display:inline-block;padding:2px 6px;background:#c81e1e;color:#fff;font:700 11px/1 system-ui,sans-serif;letter-spacing:1px}' +
    '.paywall-meter{position:fixed;bottom:0;left:0;right:0;padding:12px;background:#14213d;color:#fff}' +
    '.paywall-meter--off{display:none}.video-embed{aspect-ratio:16/9;background:#000}' +
    '.carousel{display:flex;overflow-x:auto;scroll-snap-type:x mandatory}.carousel>*{scroll-snap-align:start;flex:0 0 80%}';
  utilityCss = out;
  return out;
}
