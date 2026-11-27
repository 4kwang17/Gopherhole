/**
 * Site search over the articles and the Town Guide. Every query term must
 * match (AND). A term of three or more characters matches the start of a word,
 * a shorter one a whole word. The title counts most.
 */
import { ARTICLES, type Article } from './content/articles';
import { GUIDE, GUIDE_INTRO, GUIDE_PATH, GUIDE_REVIEWED, GUIDE_TITLE } from './content/guide';
import { sectionById } from './content/site';
import { formatDate } from './html';
import { articleText, guideBlockText, matches } from './text';

export type SearchSort = 'relevance' | 'newest';

export interface SearchResult {
  readonly href: string;
  readonly title: string;
  readonly label: string;
  readonly date: string;
  readonly dateLabel: string;
  readonly snippet: string;
}

export interface SearchOutcome {
  /** The cleaned query, as shown back to the reader. */
  readonly query: string;
  readonly sort: SearchSort;
  readonly terms: readonly string[];
  readonly truncated: boolean;
  readonly results: readonly SearchResult[];
}

const MAX_QUERY = 100;
const MAX_TERMS = 8;
const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'in', 'is', 'it', 'its', 'of', 'on', 'or',
  'that', 'the', 'this', 'to', 'was', 'were', 'with', 'what', 'who', 'which', 'when', 'where', 'how',
]);
const WORD = /[\p{L}\p{N}]+/gu;

function words(text: string): string[] {
  return text.toLowerCase().match(WORD) ?? [];
}

interface Doc {
  readonly href: string;
  readonly title: string;
  readonly label: string;
  readonly date: string;
  readonly fields: { readonly title: string[]; readonly lead: string[]; readonly tags: string[]; readonly body: string[] };
  readonly bodyText: string;
  readonly leadText: string;
}

function articleDoc(article: Article): Doc {
  const body = articleText(article);
  return {
    href: article.path,
    title: article.headline,
    label: article.section === 'archive' ? 'Archive' : `${sectionById(article.section).name} · ${article.kicker}`,
    date: article.published,
    fields: { title: words(article.headline), lead: words(article.standfirst), tags: words(article.tags.join(' ')), body: words(body) },
    bodyText: body,
    leadText: article.standfirst,
  };
}

/** One document per Town Guide subsection, linked to its heading. */
function guideDocs(): Doc[] {
  return GUIDE.flatMap((section) =>
    section.subsections.map((sub) => {
      const body = sub.blocks.map(guideBlockText).join(' ');
      return {
        href: `${GUIDE_PATH}#${sub.id}`,
        title: `${GUIDE_TITLE}: ${section.title} › ${sub.title}`,
        label: 'Town Guide',
        date: GUIDE_REVIEWED,
        fields: { title: [], lead: [], tags: words(`${section.title} ${sub.title}`), body: words(body) },
        bodyText: body,
        leadText: GUIDE_INTRO,
      };
    }),
  );
}

let index: Doc[] | undefined;

function docs(): Doc[] {
  index ??= [...ARTICLES.map(articleDoc), ...guideDocs()];
  return index;
}

/** Lone surrogates and control characters become spaces; whitespace collapses. */
export function cleanQuery(raw: string): { query: string; truncated: boolean } {
  const wellFormed = raw.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, ' ');
  // eslint-disable-next-line no-control-regex
  const collapsed = wellFormed.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim();
  const chars = Array.from(collapsed);
  if (chars.length <= MAX_QUERY) return { query: collapsed, truncated: false };
  return { query: chars.slice(0, MAX_QUERY).join('').trim(), truncated: true };
}

export function queryTerms(query: string): string[] {
  return [...new Set(words(query).filter((w) => !STOPWORDS.has(w)))].slice(0, MAX_TERMS);
}

function count(list: readonly string[], term: string): number {
  let n = 0;
  for (const w of list) if (matches(w, term)) n++;
  return n;
}

function snippet(doc: Doc, terms: readonly string[]): string {
  const text = doc.bodyText;
  const lower = text.toLowerCase();
  let at = -1;
  for (const match of lower.matchAll(WORD)) {
    if (terms.some((t) => matches(match[0], t))) {
      at = match.index ?? 0;
      break;
    }
  }
  if (at < 0) return doc.leadText;
  let start = Math.max(0, at - 70);
  let end = Math.min(text.length, at + 150);
  if (start > 0) start = text.indexOf(' ', start) + 1;
  if (end < text.length) end = Math.max(text.lastIndexOf(' ', end), at + 1);
  return `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`;
}

export function search(rawQuery: string, rawSort: string): SearchOutcome {
  const { query, truncated } = cleanQuery(rawQuery);
  const sort: SearchSort = rawSort === 'newest' ? 'newest' : 'relevance';
  const terms = queryTerms(query);
  if (terms.length === 0) return { query, sort, terms, truncated, results: [] };
  const scored: { doc: Doc; score: number }[] = [];
  for (const doc of docs()) {
    let score = 0;
    let all = true;
    for (const term of terms) {
      const s =
        count(doc.fields.title, term) * 8 +
        count(doc.fields.lead, term) * 3 +
        count(doc.fields.tags, term) * 4 +
        count(doc.fields.body, term);
      if (s === 0) {
        all = false;
        break;
      }
      score += s;
    }
    if (all) scored.push({ doc, score });
  }
  scored.sort((a, b) =>
    sort === 'newest'
      ? b.doc.date.localeCompare(a.doc.date) || b.score - a.score || a.doc.href.localeCompare(b.doc.href)
      : b.score - a.score || b.doc.date.localeCompare(a.doc.date) || a.doc.href.localeCompare(b.doc.href),
  );
  return {
    query,
    sort,
    terms,
    truncated,
    results: scored.map(({ doc }) => ({
      href: doc.href,
      title: doc.title,
      label: doc.label,
      date: doc.date,
      dateLabel: formatDate(doc.date),
      snippet: snippet(doc, terms),
    })),
  };
}
