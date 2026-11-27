import type { GopherRequest, Menu, MenuItem, TextDocument } from './types';
import { LIMITS, sanitizeField } from './sanitize';

const CRLF = '\r\n';
const TERMINATOR = '.' + CRLF;

/** Exactly one character (code point) with TAB, CR, LF and NUL removed; `i` when nothing is left. */
function wireType(type: string): string {
  const clean = sanitizeField(type);
  const cp = clean.codePointAt(0);
  if (cp === undefined) return 'i';
  return String.fromCodePoint(cp);
}

/** An integer from 0 to 65535. Anything else is written as 0. */
function wirePort(port: number): string {
  if (!Number.isFinite(port)) return '0';
  const p = Math.trunc(port);
  return p >= 0 && p <= LIMITS.maxPort ? String(p) : '0';
}

function menuLine(item: MenuItem): string {
  return (
    wireType(item.type) +
    sanitizeField(item.display) +
    '\t' +
    sanitizeField(item.selector) +
    '\t' +
    sanitizeField(item.host) +
    '\t' +
    wirePort(item.port)
  );
}

/**
 * Splits wire text into lines. Accepts CRLF and bare LF; a final line without a line
 * ending (the connection closed) still counts. The empty string has no lines.
 */
function splitLines(wire: string): string[] {
  if (wire === '') return [];
  const parts = wire.split('\n');
  if (parts[parts.length - 1] === '') parts.pop();
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i] as string;
    if (p.endsWith('\r')) parts[i] = p.slice(0, -1);
  }
  return parts;
}

function parsePort(field: string | undefined): number {
  if (field === undefined) return 0;
  const m = /^\s*(\d+)/.exec(field);
  if (!m) return 0;
  const n = Number(m[1]);
  return n <= LIMITS.maxPort ? n : 0;
}

/**
 * Menu to wire text: one `<type><display>TAB<selector>TAB<host>TAB<port>CRLF` line per
 * item, then the terminator line `.` CRLF. Fields are sanitized on the way out, so text
 * taken from a page can never add, split or alter a line.
 */
export function serializeMenu(menu: Menu): string {
  let out = '';
  for (const item of menu.items) out += menuLine(item) + CRLF;
  return out + TERMINATOR;
}

/**
 * Wire text to menu. Tolerant: accepts bare LF line endings, ignores fields after the
 * port, and accepts a response that ends without a terminator line. Any single type
 * character is preserved.
 */
export function parseMenu(wire: string): Menu {
  const items: MenuItem[] = [];
  for (const line of splitLines(wire)) {
    if (line === '.') break;
    if (line === '') continue;
    const cp = line.codePointAt(0) as number;
    const typeLength = cp > 0xffff ? 2 : 1;
    const fields = line.slice(typeLength).split('\t');
    items.push({
      type: line.slice(0, typeLength),
      display: fields[0] ?? '',
      selector: fields[1] ?? '',
      host: fields[2] ?? '',
      port: parsePort(fields[3]),
    });
  }
  return { items };
}

/** Text document to wire text: CRLF line endings, dot-stuffing, then the terminator line. */
export function serializeText(doc: TextDocument): string {
  let out = '';
  for (const raw of doc.lines) {
    // A line holds no CR or LF by contract. If one does anyway, it becomes several lines,
    // each stuffed on its own, so the framing can never break.
    const parts = raw.includes('\r') || raw.includes('\n') ? raw.split(/\r\n|\r|\n/) : [raw];
    for (const line of parts) out += (line.startsWith('.') ? '.' + line : line) + CRLF;
  }
  return out + TERMINATOR;
}

/**
 * Wire text to text document. Tolerant in the same ways as `parseMenu`. Undoes dot-stuffing:
 * a line that starts with `..` loses its first `.`. A line with a single leading `.` from a
 * server that did not stuff is kept as it is.
 */
export function parseText(wire: string): TextDocument {
  const lines: string[] = [];
  for (const line of splitLines(wire)) {
    if (line === '.') break;
    lines.push(line.startsWith('..') ? line.slice(1) : line);
  }
  return { lines };
}

/**
 * Parses one request line (with or without its line ending). The selector runs up to the
 * first TAB; what follows the TAB, up to the next TAB or the end, is the search string.
 */
export function parseRequest(line: string): GopherRequest {
  const end = line.search(/[\r\n]/);
  const s = end >= 0 ? line.slice(0, end) : line;
  const tab = s.indexOf('\t');
  if (tab < 0) return { selector: s };
  const rest = s.slice(tab + 1);
  const tab2 = rest.indexOf('\t');
  return { selector: s.slice(0, tab), search: tab2 < 0 ? rest : rest.slice(0, tab2) };
}

/**
 * The compact listing agents receive through MCP: the wire format with the constant
 * fields left out. One line per item, lines joined by LF, no terminator:
 *   `i` items:                       `i<display>`
 *   items on `home.host:home.port`:  `<type><display>TAB<selector>`
 *   items on any other host or port: `<type><display>TAB<selector>TAB<host>TAB<port>`
 * It is never longer than `serializeMenu(menu)`, so a budget met on the wire form holds here.
 */
export function formatMenuCompact(menu: Menu, home: { host: string; port: number }): string {
  const homeHost = sanitizeField(home.host);
  const homePort = wirePort(home.port);
  const lines: string[] = [];
  for (const item of menu.items) {
    const type = wireType(item.type);
    const display = sanitizeField(item.display);
    if (type === 'i') {
      lines.push('i' + display);
      continue;
    }
    const selector = sanitizeField(item.selector);
    const host = sanitizeField(item.host);
    const port = wirePort(item.port);
    if (host === homeHost && port === homePort) lines.push(type + display + '\t' + selector);
    else lines.push(type + display + '\t' + selector + '\t' + host + '\t' + port);
  }
  return lines.join('\n');
}
