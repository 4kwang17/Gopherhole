/**
 * The markdown reader baseline: the whole page converted to markdown locally, the way
 * common fetch-as-markdown tools do it. See "Arms" in .kiro/steering/benchmark.md.
 *
 * - `script` and `style` elements are removed. Nothing else is: no readability-style
 *   extraction, no visibility checks. Navigation, footers, forms' visible text and every
 *   link stay, so a multi-page task can still be followed.
 * - Links (`a[href]`) and image sources are made absolute against the page URL (or its
 *   `<base href>`), so the model can pass them straight back to the tool.
 * - Tables become GFM pipe tables. Turndown's default writes each cell as its own
 *   paragraph, which makes a table unreadable and the baseline unfairly weak.
 * - Everything else is Turndown 7 with ATX headings and fenced code blocks.
 */
import { parseHTML } from 'linkedom';
import TurndownService from 'turndown';

/** The little of the DOM the table rules use. linkedom provides it. */
interface DomNode {
  readonly nodeName: string;
  readonly nodeType: number;
  readonly parentNode: DomNode | null;
  readonly childNodes: ArrayLike<DomNode>;
  readonly textContent: string | null;
  querySelector?(selector: string): DomNode | null;
}

const asNode = (value: unknown): DomNode => value as DomNode;

function elementChildren(node: DomNode): DomNode[] {
  return Array.from(node.childNodes).filter((n) => n.nodeType === 1);
}

function enclosingTable(node: DomNode): DomNode | null {
  for (let n = node.parentNode; n !== null; n = n.parentNode) {
    if (n.nodeName === 'TABLE') return n;
  }
  return null;
}

function cellText(content: string): string {
  return content.replace(/\s*\n+\s*/g, ' ').replace(/\|/g, '\\|').trim();
}

function createService(): TurndownService {
  const service = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' });
  service.addRule('table-cell', {
    filter: ['th', 'td'],
    replacement: (content, node) => {
      const cell = asNode(node);
      const first = cell.parentNode !== null && elementChildren(cell.parentNode)[0] === cell;
      return `${first ? '| ' : ' '}${cellText(content)} |`;
    },
  });
  service.addRule('table-row', {
    filter: 'tr',
    replacement: (content, node) => {
      const row = asNode(node);
      const table = enclosingTable(row);
      const firstRow = table?.querySelector?.('tr') === row;
      if (!firstRow) return `\n${content}`;
      const cells = elementChildren(row).filter((c) => c.nodeName === 'TH' || c.nodeName === 'TD').length;
      return `\n${content}\n|${' --- |'.repeat(Math.max(1, cells))}`;
    },
  });
  service.addRule('table-section', {
    filter: ['thead', 'tbody', 'tfoot'],
    replacement: (content) => content,
  });
  service.addRule('table-caption', {
    filter: 'caption',
    replacement: () => '',
  });
  service.addRule('table', {
    filter: 'table',
    replacement: (content, node) => {
      const caption = asNode(node).querySelector?.('caption')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
      const rows = content.replace(/\n{2,}/g, '\n').trim();
      return `\n\n${caption === '' ? '' : `${caption}\n\n`}${rows}\n\n`;
    },
  });
  return service;
}

const service = createService();

function absolute(value: string, base: string): string {
  try {
    return new URL(value, base).href;
  } catch {
    return value;
  }
}

/** The element operations used below. linkedom's types refer to the browser DOM, which this package does not load. */
interface DomElement {
  remove(): void;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
}

/** The markdown the `fetch_markdown` tool returns for a page, before the URL line. */
export function htmlToMarkdown(html: string, pageUrl: string): string {
  // linkedom takes the first element as the document element, so a page without an
  // <html> element (it is optional in HTML) would lose everything after its first element.
  const { document } = parseHTML(/<html[\s>]/i.test(html) ? html : `<html>${html}</html>`);
  const all =(selector: string): DomElement[] => Array.from(document.querySelectorAll(selector) as Iterable<unknown>) as DomElement[];
  for (const element of all('script, style')) element.remove();

  const baseElement = document.querySelector('base[href]') as DomElement | null;
  const baseHref = baseElement?.getAttribute('href');
  const base = baseHref ? absolute(baseHref, pageUrl) : pageUrl;
  for (const link of all('a[href]')) {
    const href = link.getAttribute('href');
    if (href !== null) link.setAttribute('href', absolute(href, base));
  }
  for (const image of all('img[src]')) {
    const src = image.getAttribute('src');
    if (src !== null) image.setAttribute('src', absolute(src, base));
  }

  const root = document.documentElement;
  if (root === null || root === undefined) return '';
  // Turndown's types name the browser DOM; linkedom's nodes are structurally what it reads.
  return service.turndown(root as unknown as Parameters<TurndownService['turndown']>[0]);
}
