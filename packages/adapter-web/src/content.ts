/**
 * What to do with a fetched body: HTML goes to the compiler, plain text becomes a text
 * document, anything else is refused. Bodies are decoded by the declared charset.
 */
import { MAX_TEXT_LINE_CODE_POINTS } from '@gopherhole/core';
import type { CompiledPage } from '@gopherhole/core';
import { stripControls } from './errors';

export type ContentKind = 'html' | 'text' | 'other';

export interface ContentType {
  /** False when there was no header at all. */
  readonly present: boolean;
  /** `type/subtype` in lower case, or `null` when the header is missing or malformed. */
  readonly essence: string | null;
  readonly charset: string | null;
}

const TOKEN = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/;

export function parseContentType(value: string | undefined): ContentType {
  if (value === undefined) return { present: false, essence: null, charset: null };
  const [first, ...params] = value.split(';');
  const essence = (first ?? '').trim().toLowerCase();
  let charset: string | null = null;
  for (const p of params) {
    const m = /^\s*charset\s*=\s*"?([^";\s]+)"?\s*$/i.exec(p);
    if (m) charset = (m[1] as string).toLowerCase();
  }
  return { present: true, essence: TOKEN.test(essence) ? essence : null, charset };
}

/** Decides from the header, sniffing only when there is none. A malformed header is refused. */
export function contentKind(type: ContentType, body: Uint8Array): ContentKind {
  if (!type.present) return looksLikeText(body) ? 'html' : 'other';
  switch (type.essence) {
    case 'text/html':
    case 'application/xhtml+xml':
      return 'html';
    case 'text/plain':
      return 'text';
    default:
      return 'other';
  }
}

/** No NUL bytes in the first kilobyte: a cheap test that a body is not binary. */
export function looksLikeText(body: Uint8Array): boolean {
  const n = Math.min(body.byteLength, 1024);
  for (let i = 0; i < n; i++) if (body[i] === 0) return false;
  return true;
}

function bomEncoding(body: Uint8Array): string | null {
  if (body[0] === 0xef && body[1] === 0xbb && body[2] === 0xbf) return 'utf-8';
  if (body[0] === 0xff && body[1] === 0xfe) return 'utf-16le';
  if (body[0] === 0xfe && body[1] === 0xff) return 'utf-16be';
  return null;
}

/** The charset of a `<meta>` tag in the first 1024 bytes, as browsers prescan for it. */
export function metaCharset(body: Uint8Array): string | null {
  const head = Buffer.from(body.subarray(0, 1024)).toString('latin1');
  const m = /<meta[^>]*?charset\s*=\s*["']?\s*([A-Za-z0-9_:.+-]+)/i.exec(head);
  if (!m) return null;
  const label = (m[1] as string).toLowerCase();
  // An ASCII-compatible document cannot declare UTF-16 in its own markup.
  return label.startsWith('utf-16') ? 'utf-8' : label;
}

function decoderFor(label: string): TextDecoder | null {
  try {
    return new TextDecoder(label, { fatal: false });
  } catch {
    return null;
  }
}

/**
 * Decodes by, in order: a byte order mark, the header's charset, a `<meta>` charset
 * (HTML only), UTF-8. An unknown label falls through to the next source.
 */
export function decodeBody(body: Uint8Array, headerCharset: string | null, html: boolean): string {
  const labels = [bomEncoding(body), headerCharset, html ? metaCharset(body) : null, 'utf-8'];
  for (const label of labels) {
    if (label === null) continue;
    const decoder = decoderFor(label);
    if (decoder !== null) return decoder.decode(body);
  }
  return new TextDecoder('utf-8').decode(body);
}

/**
 * Longest line kept from a plain-text document; longer ones are split. It is the
 * renderer's own limit, past which the renderer would cut the line.
 */
const MAX_LINE_POINTS = MAX_TEXT_LINE_CODE_POINTS;

/** Lines of a plain-text document: no control characters but TAB, no over-long lines. */
export function textLines(text: string): string[] {
  const raw = text.split(/\r\n|\r|\n/);
  if (raw.length > 1 && raw[raw.length - 1] === '') raw.pop();
  const lines: string[] = [];
  for (const line of raw) {
    const clean = Array.from(line.replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g, ''));
    if (clean.length <= MAX_LINE_POINTS) {
      lines.push(clean.join(''));
      continue;
    }
    for (let i = 0; i < clean.length; i += MAX_LINE_POINTS) lines.push(clean.slice(i, i + MAX_LINE_POINTS).join(''));
  }
  return lines;
}

function titleFor(url: URL): string {
  const last = url.pathname.split('/').filter((s) => s !== '').pop();
  if (last === undefined) return url.hostname;
  try {
    return stripControls(decodeURIComponent(last));
  } catch {
    return last;
  }
}

/**
 * A plain-text document as a compiled page: a root menu that points at one text node,
 * so a link to the page (a type 1 item) still opens a menu.
 */
export function textPage(text: string, url: URL, estimateTokens: (t: string) => number): CompiledPage {
  const title = titleFor(url);
  const rawTokens = estimateTokens(text);
  return {
    baseUrl: url.href,
    title,
    rootId: 'root',
    nodes: {
      root: {
        kind: 'menu',
        id: 'root',
        title,
        entries: [
          { kind: 'info', text: title },
          { kind: 'info', text: 'Plain text document.' },
          { kind: 'node', id: 'text', title: 'Full text' },
        ],
      },
      text: { kind: 'text', id: 'text', title, lines: textLines(text) },
    },
    anchors: {},
    stats: {
      rawBytes: Buffer.byteLength(text, 'utf8'),
      rawTokens,
      codeTokens: 0,
      boilerplateTokens: 0,
      contentTokens: rawTokens,
    },
  };
}
