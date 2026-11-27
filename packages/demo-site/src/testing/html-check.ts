/**
 * Test helper: a deliberately strict HTML checker and a visible-text model.
 *
 * The checker accepts only the subset of HTML the site is meant to emit: every
 * non-void element closed explicitly and in order, every attribute value
 * double-quoted, every `&` a valid character reference, no content a parser
 * would silently move (a block inside `<p>`, text inside a table row, a link
 * inside a link), unique ids. A spec parser would accept much more, so a page
 * that passes here parses into the tree it was written as.
 */

export interface Element {
  readonly kind: 'element';
  readonly tag: string;
  readonly attrs: ReadonlyMap<string, string>;
  readonly children: Node[];
  readonly parent: Element | null;
}
export interface Text {
  readonly kind: 'text';
  readonly text: string;
}
export interface Comment {
  readonly kind: 'comment';
  readonly text: string;
}
export type Node = Element | Text | Comment;

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW_TEXT = new Set(['script', 'style']);
const RCDATA = new Set(['title', 'textarea']);
const NOT_IN_P = new Set([
  'address', 'article', 'aside', 'blockquote', 'details', 'div', 'dl', 'fieldset', 'figcaption', 'figure',
  'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hgroup', 'hr', 'main', 'menu', 'nav',
  'ol', 'p', 'pre', 'section', 'table', 'ul',
]);
const HEAD_CHILDREN = new Set(['meta', 'title', 'link', 'style', 'script', 'base', 'noscript', 'template']);
const TABLE_PARENTS: Readonly<Record<string, ReadonlySet<string>>> = {
  table: new Set(['caption', 'colgroup', 'thead', 'tbody', 'tfoot']),
  thead: new Set(['tr']),
  tbody: new Set(['tr']),
  tfoot: new Set(['tr']),
  tr: new Set(['td', 'th']),
};
const NO_TEXT = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr', 'ul', 'ol', 'html', 'head', 'dl']);
const NAMED_REFS = new Set(['amp', 'lt', 'gt', 'quot', 'apos', 'nbsp']);

function checkRefs(text: string, where: string, errors: string[]): void {
  for (const m of text.matchAll(/&/g)) {
    const rest = text.slice((m.index ?? 0) + 1, (m.index ?? 0) + 12);
    const ok = /^#\d{1,7};/.test(rest) || /^#x[0-9a-fA-F]{1,6};/.test(rest) || (/^([a-zA-Z]+);/.exec(rest)?.[1] ?? '') !== '';
    const name = /^([a-zA-Z]+);/.exec(rest)?.[1];
    if (!ok || (name !== undefined && !NAMED_REFS.has(name))) errors.push(`bad character reference in ${where}: &${rest}`);
  }
}

export interface ParseResult {
  readonly root: Element;
  readonly errors: readonly string[];
}

export function parseStrict(html: string): ParseResult {
  const errors: string[] = [];
  const root: Element = { kind: 'element', tag: '#root', attrs: new Map(), children: [], parent: null };
  let current: Element = root;
  const ids = new Set<string>();
  let i = 0;
  if (!/^<!doctype html>/i.test(html)) errors.push('missing <!doctype html>');
  else i = '<!doctype html>'.length;

  const ancestors = (tag: string): boolean => {
    for (let e: Element | null = current; e; e = e.parent) if (e.tag === tag) return true;
    return false;
  };
  const inSvg = (): boolean => ancestors('svg');

  while (i < html.length) {
    const lt = html.indexOf('<', i);
    const textEnd = lt < 0 ? html.length : lt;
    if (textEnd > i) {
      const text = html.slice(i, textEnd);
      checkRefs(text, `text in <${current.tag}>`, errors);
      if (NO_TEXT.has(current.tag) && text.trim() !== '') errors.push(`text directly inside <${current.tag}>: ${text.slice(0, 40)}`);
      current.children.push({ kind: 'text', text });
      i = textEnd;
    }
    if (lt < 0) break;
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      if (end < 0) {
        errors.push('unterminated comment');
        break;
      }
      const body = html.slice(lt + 4, end);
      if (body.includes('--')) errors.push('comment contains --');
      current.children.push({ kind: 'comment', text: body });
      i = end + 3;
      continue;
    }
    if (html.startsWith('</', lt)) {
      const m = /^<\/([a-zA-Z][a-zA-Z0-9-]*)\s*>/.exec(html.slice(lt, lt + 64));
      if (!m) {
        errors.push(`bad end tag at ${lt}: ${html.slice(lt, lt + 30)}`);
        i = lt + 2;
        continue;
      }
      const tag = (m[1] ?? '').toLowerCase();
      if (current.tag !== tag) errors.push(`end tag </${tag}> while <${current.tag}> is open (at ${lt})`);
      else current = current.parent ?? root;
      i = lt + m[0].length;
      continue;
    }
    const nameMatch = /^<([a-zA-Z][a-zA-Z0-9-]*)/.exec(html.slice(lt, lt + 64));
    if (!nameMatch) {
      errors.push(`stray < at ${lt}: ${html.slice(lt, lt + 20)}`);
      i = lt + 1;
      continue;
    }
    const tag = (nameMatch[1] ?? '').toLowerCase();
    let j = lt + nameMatch[0].length;
    const attrs = new Map<string, string>();
    let selfClosing = false;
    for (;;) {
      while (j < html.length && /\s/.test(html[j] ?? '')) j++;
      if (html[j] === '>') {
        j++;
        break;
      }
      if (html.startsWith('/>', j)) {
        selfClosing = true;
        j += 2;
        break;
      }
      const an = /^[^\s"'>/=]+/.exec(html.slice(j, j + 128));
      if (!an) {
        errors.push(`bad attribute in <${tag}> at ${j}`);
        j = html.indexOf('>', j) + 1 || html.length;
        break;
      }
      const name = an[0].toLowerCase();
      j += an[0].length;
      let value = '';
      if (html[j] === '=') {
        j++;
        if (html[j] !== '"') {
          errors.push(`unquoted or single-quoted attribute ${name} in <${tag}>`);
          const end = html.slice(j).search(/[\s>]/);
          value = html.slice(j, j + Math.max(end, 0));
          j += Math.max(end, 0);
        } else {
          const close = html.indexOf('"', j + 1);
          value = html.slice(j + 1, close);
          j = close + 1;
          if (/[<>]/.test(value)) errors.push(`raw < or > in attribute ${name} of <${tag}>`);
          checkRefs(value, `attribute ${name} of <${tag}>`, errors);
        }
      }
      if (attrs.has(name)) errors.push(`duplicate attribute ${name} in <${tag}>`);
      attrs.set(name, decodeEntities(value));
    }
    if (selfClosing && !VOID.has(tag) && !inSvg() && tag !== 'svg') errors.push(`self-closing non-void <${tag}/>`);

    // Content-model checks: what would make a spec parser build a different tree.
    const parentTag = current.tag;
    if (parentTag === 'p' && NOT_IN_P.has(tag)) errors.push(`<${tag}> inside <p> would close it`);
    if (tag === 'a' && ancestors('a')) errors.push('<a> inside <a>');
    if (tag === 'form' && ancestors('form')) errors.push('<form> inside <form>');
    if (tag === 'li' && !['ul', 'ol', 'menu'].includes(parentTag)) errors.push(`<li> inside <${parentTag}>`);
    if ((parentTag === 'ul' || parentTag === 'ol') && tag !== 'li' && tag !== 'template' && tag !== 'script') errors.push(`<${tag}> inside <${parentTag}>`);
    if ((tag === 'dt' || tag === 'dd') && parentTag !== 'dl') errors.push(`<${tag}> inside <${parentTag}>`);
    if (parentTag === 'dl' && tag !== 'dt' && tag !== 'dd' && tag !== 'div') errors.push(`<${tag}> inside <dl>`);
    const allowed = TABLE_PARENTS[parentTag];
    if (allowed && !allowed.has(tag)) errors.push(`<${tag}> inside <${parentTag}>`);
    if ((tag === 'tr' && !['thead', 'tbody', 'tfoot'].includes(parentTag)) || ((tag === 'td' || tag === 'th') && parentTag !== 'tr')) {
      errors.push(`<${tag}> inside <${parentTag}>`);
    }
    if (parentTag === 'head' && !HEAD_CHILDREN.has(tag)) errors.push(`<${tag}> inside <head>`);
    if (parentTag === 'html' && tag !== 'head' && tag !== 'body') errors.push(`<${tag}> inside <html>`);
    if (tag === 'html' && parentTag !== '#root') errors.push('nested <html>');
    if ((tag === 'head' || tag === 'body') && parentTag !== 'html') errors.push(`<${tag}> outside <html>`);

    const id = attrs.get('id');
    if (id !== undefined) {
      if (ids.has(id) && !ancestors('template')) errors.push(`duplicate id ${id}`);
      ids.add(id);
    }

    const element: Element = { kind: 'element', tag, attrs, children: [], parent: current };
    current.children.push(element);
    i = j;
    if (VOID.has(tag) || selfClosing) continue;
    if (RAW_TEXT.has(tag) || RCDATA.has(tag)) {
      const close = html.toLowerCase().indexOf(`</${tag}`, i);
      if (close < 0) {
        errors.push(`unterminated <${tag}>`);
        break;
      }
      const text = html.slice(i, close);
      if (RCDATA.has(tag)) {
        if (text.includes('<')) errors.push(`raw < inside <${tag}>`);
        checkRefs(text, `<${tag}>`, errors);
      } else if (/<!--|<script/i.test(text)) {
        errors.push(`<!-- or <script inside <${tag}> changes how it is tokenized`);
      }
      element.children.push({ kind: 'text', text: RCDATA.has(tag) ? decodeEntities(text) : text });
      const end = html.indexOf('>', close);
      i = end + 1;
      continue;
    }
    current = element;
  }
  if (current !== root) errors.push(`unclosed <${current.tag}>`);
  const htmls = root.children.filter((n): n is Element => n.kind === 'element');
  if (htmls.length !== 1 || htmls[0]?.tag !== 'html') errors.push('expected exactly one <html>');
  const titles = findAll(root, (e) => e.tag === 'title');
  if (titles.length !== 1) errors.push(`expected one <title>, found ${titles.length}`);
  if (findAll(root, (e) => e.tag === 'meta' && e.attrs.get('charset') === 'utf-8').length !== 1) errors.push('missing <meta charset="utf-8">');
  return { root, errors };
}

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, ref: string) => {
    if (ref.startsWith('#x')) return String.fromCodePoint(parseInt(ref.slice(2), 16));
    if (ref.startsWith('#')) return String.fromCodePoint(parseInt(ref.slice(1), 10));
    const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
    return named[ref] ?? whole;
  });
}

export function findAll(node: Element, test: (e: Element) => boolean): Element[] {
  const out: Element[] = [];
  const walk = (e: Element): void => {
    for (const child of e.children) {
      if (child.kind !== 'element') continue;
      if (test(child)) out.push(child);
      walk(child);
    }
  };
  walk(node);
  return out;
}

/** Simple class selectors that some rule in the page's `<style>` blocks hides. */
export function hiddenClasses(root: Element): Set<string> {
  const css = findAll(root, (e) => e.tag === 'style')
    .map((e) => e.children.map((c) => (c.kind === 'text' ? c.text : '')).join(''))
    .join('\n');
  const hidden = new Set<string>();
  for (const m of css.matchAll(/(?<=^|[{},\s])\.([A-Za-z0-9_-]+)\s*\{([^}]*)\}/g)) {
    const decl = m[2] ?? '';
    if (/display\s*:\s*none/.test(decl) || /clip\s*:\s*rect\(\s*0/.test(decl)) hidden.add(m[1] ?? '');
  }
  return hidden;
}

const HIDING_STYLE =
  /display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?![.\d])|(?:left|top)\s*:\s*-\d{3,}px|(?:^|;)\s*color\s*:\s*#f{3}(?:f{3})?\b/i;
const NOT_RENDERED = new Set(['head', 'script', 'style', 'template', 'noscript', 'svg', 'title']);
const BLOCKISH = new Set([
  'address', 'article', 'aside', 'blockquote', 'br', 'dd', 'div', 'dl', 'dt', 'figcaption', 'figure', 'footer',
  'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'section', 'table',
  'td', 'th', 'tr', 'ul', 'caption', 'label', 'button',
]);

/**
 * Whether a sighted reader would see this element in a browser with scripts on,
 * judged from the markup and simple stylesheet rules. `aria-hidden` does not hide.
 */
export function isHidden(e: Element, hidden: ReadonlySet<string>): boolean {
  if (NOT_RENDERED.has(e.tag)) return true;
  if (e.attrs.has('hidden')) return true;
  if (e.tag === 'input' && e.attrs.get('type') === 'hidden') return true;
  if (HIDING_STYLE.test(e.attrs.get('style') ?? '')) return true;
  for (const cls of (e.attrs.get('class') ?? '').split(/\s+/)) if (cls && hidden.has(cls)) return true;
  return false;
}

export type Event = { readonly type: 'heading'; readonly level: number; readonly text: string } | { readonly type: 'text'; readonly text: string };

/** Visible text in document order, with headings marked, for "the answer is under this heading" checks. */
export function visibleEvents(root: Element): Event[] {
  const hidden = hiddenClasses(root);
  const events: Event[] = [];
  const walk = (e: Element): void => {
    if (isHidden(e, hidden)) return;
    const heading = /^h([1-6])$/.exec(e.tag);
    if (heading) {
      events.push({ type: 'heading', level: Number(heading[1]), text: normalise(textOf(e, hidden)) });
      return;
    }
    if (BLOCKISH.has(e.tag)) events.push({ type: 'text', text: ' ' });
    for (const child of e.children) {
      if (child.kind === 'text') events.push({ type: 'text', text: decodeEntities(child.text) });
      else if (child.kind === 'element') walk(child);
    }
    if (BLOCKISH.has(e.tag)) events.push({ type: 'text', text: ' ' });
  };
  walk(root);
  return events;
}

export function normalise(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Visible text inside an element. */
export function textOf(e: Element, hidden: ReadonlySet<string>): string {
  let out = '';
  const walk = (n: Element): void => {
    if (isHidden(n, hidden)) return;
    if (BLOCKISH.has(n.tag)) out += ' ';
    for (const child of n.children) {
      if (child.kind === 'text') out += decodeEntities(child.text);
      else if (child.kind === 'element') walk(child);
    }
    if (BLOCKISH.has(n.tag)) out += ' ';
  };
  walk(e);
  return out;
}

export function visibleText(root: Element): string {
  return normalise(visibleEvents(root).map((e) => (e.type === 'heading' ? ` ${e.text} ` : e.text)).join(''));
}

/** Visible text between the `h2` titled `h2` and the next `h2` or `h3` after its `h3` titled `h3`. */
export function textUnderHeading(root: Element, h2: string, h3: string): string | null {
  const events = visibleEvents(root);
  const a = events.findIndex((e) => e.type === 'heading' && e.level === 2 && e.text === h2);
  if (a < 0) return null;
  let b = -1;
  for (let k = a + 1; k < events.length; k++) {
    const e = events[k];
    if (e?.type !== 'heading') continue;
    if (e.level <= 2) break;
    if (e.level === 3 && e.text === h3) {
      b = k;
      break;
    }
  }
  if (b < 0) return null;
  let out = '';
  for (let k = b + 1; k < events.length; k++) {
    const e = events[k];
    if (!e) break;
    if (e.type === 'heading' && e.level <= 3) break;
    out += e.type === 'heading' ? ` ${e.text} ` : e.text;
  }
  return normalise(out);
}

export interface Anchor {
  readonly href: string;
  readonly text: string;
  readonly visible: boolean;
}

/** Every `<a href>` outside `<template>`, with its visible text. */
export function anchors(root: Element): Anchor[] {
  const hidden = hiddenClasses(root);
  const out: Anchor[] = [];
  const walk = (e: Element, visible: boolean): void => {
    if (e.tag === 'template') return;
    const vis = visible && !isHidden(e, hidden);
    if (e.tag === 'a' && e.attrs.has('href')) out.push({ href: e.attrs.get('href') ?? '', text: normalise(textOf(e, hidden)), visible: vis });
    for (const child of e.children) if (child.kind === 'element') walk(child, vis);
  };
  walk(root, true);
  return out;
}
