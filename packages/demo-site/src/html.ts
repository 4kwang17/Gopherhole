/** Small, pure helpers for writing HTML strings. */

const ENTITY: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escapes text for use in element content or a double-quoted attribute value. */
export function esc(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => ENTITY[ch] ?? ch);
}

/**
 * JSON that is safe inside a `<script>` element: no `<`, `>` or `&`, so the data
 * can never close the element or open a comment, and no raw line separators.
 */
export function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Relative URL from page `from` to the root-relative target `to`.
 *
 * Every link on the site is page-relative, so the same HTML works when the
 * gateway resolves it against `https://demo/<path>` and when a browser shows it
 * under a prefix such as `/demo/<path>`.
 */
export function rel(from: string, to: string): string {
  const cut = to.search(/[?#]/);
  const toPath = cut >= 0 ? to.slice(0, cut) : to;
  const suffix = cut >= 0 ? to.slice(cut) : '';
  const fromDirs = from.split('/').slice(1, -1);
  const toSegments = toPath.split('/').slice(1);
  const toDirs = toSegments.slice(0, -1);
  let common = 0;
  while (common < fromDirs.length && common < toDirs.length && fromDirs[common] === toDirs[common]) {
    common++;
  }
  const result = '../'.repeat(fromDirs.length - common) + toSegments.slice(common).join('/');
  return (result === '' ? './' : result) + suffix;
}

/** `href` value for a link written on page `from`. A bare `#fragment` stays as it is. */
export function href(from: string, to: string): string {
  return to.startsWith('#') ? to : rel(from, to);
}

/** `<a>` element with escaped text. */
export function link(from: string, to: string, text: string, attrs = ''): string {
  return `<a href="${esc(href(from, to))}"${attrs ? ' ' + attrs : ''}>${esc(text)}</a>`;
}

/** Link markup inside authored text: `[[/path#fragment|link text]]`. */
const INLINE_LINK = /\[\[([^|\]]+)\|([^\]]+)\]\]/g;

/** Authored text to HTML: escapes everything and turns `[[path|text]]` into links. */
export function inline(from: string, text: string): string {
  let out = '';
  let last = 0;
  for (const match of text.matchAll(INLINE_LINK)) {
    const at = match.index ?? 0;
    out += esc(text.slice(last, at));
    out += link(from, match[1] ?? '/', match[2] ?? '');
    last = at + match[0].length;
  }
  return out + esc(text.slice(last));
}

/** Authored text to plain text: link markup becomes its link text. */
export function plain(text: string): string {
  return text.replace(INLINE_LINK, '$2');
}

/** Root-relative targets of the links in authored text. */
export function inlineTargets(text: string): string[] {
  return [...text.matchAll(INLINE_LINK)].map((m) => m[1] ?? '');
}

export function dataSvg(svg: string): string {
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function parts(iso: string): [number, number, number] {
  const [y, m, d] = iso.split('-').map(Number);
  return [y ?? 1970, m ?? 1, d ?? 1];
}

/** `2026-11-21` → `21 November 2026`. Pure: uses fixed dates, never the clock. */
export function formatDate(iso: string): string {
  const [y, m, d] = parts(iso);
  return `${d} ${MONTHS[m - 1] ?? ''} ${y}`;
}

/** `2026-11-21` → `Saturday 21 November 2026`. */
export function formatLongDate(iso: string): string {
  const [y, m, d] = parts(iso);
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] ?? '';
  return `${weekday} ${formatDate(iso)}`;
}

export function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}
