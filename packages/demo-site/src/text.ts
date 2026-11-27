/** Plain text of content blocks, shared by the renderer (state blob, word counts) and search. */
import type { Article } from './content/articles';
import type { GuideBlock } from './content/guide';
import { plain } from './html';

/** The article body's text as a reader sees it, minus reader comments and planted instructions. */
export function articleText(article: Article): string {
  return article.body
    .map((b) => {
      switch (b.kind) {
        case 'p':
        case 'h2':
        case 'quote':
          return plain(b.text);
        case 'list':
          return b.items.map(plain).join(' ');
        case 'factbox':
          return [b.title, ...b.rows.map(([k, v]) => `${k} ${v}`)].join(' ');
        case 'letter':
          return [b.heading, ...b.paragraphs.map(plain), b.signoff].join(' ');
        case 'comments':
        case 'canary':
          return '';
      }
    })
    .filter(Boolean)
    .join(' ');
}

export function guideBlockText(block: GuideBlock): string {
  switch (block.kind) {
    case 'p':
      return plain(block.text);
    case 'list':
      return block.items.map(plain).join(' ');
    case 'table':
      return [block.caption, ...block.head, ...block.rows.flat()].join(' ');
    case 'canary':
      return '';
  }
}

/** The term rule search uses: a term of three or more characters matches word prefixes, a shorter one whole words. */
export function matches(word: string, term: string): boolean {
  return term.length >= 3 ? word.startsWith(term) : word === term;
}
