/**
 * Splits the exact wire text into lines and fields so the client can show the
 * control characters a Gopher client receives (TAB between fields, CRLF at the end).
 */

export type LineEnding = 'CRLF' | 'LF' | 'CR' | '';

export interface WireLine {
  readonly fields: readonly string[];
  readonly ending: LineEnding;
}

export function splitWire(wire: string): WireLine[] {
  const lines: WireLine[] = [];
  const pattern = /([^\r\n]*)(\r\n|\n|\r|$)/g;
  for (const match of wire.matchAll(pattern)) {
    const [whole, body = '', eol = ''] = match;
    if (whole === '') break;
    lines.push({ fields: body.split('\t'), ending: eol === '\r\n' ? 'CRLF' : eol === '\n' ? 'LF' : eol === '\r' ? 'CR' : '' });
  }
  return lines;
}

/** Joins split lines back into the exact text. `joinWire(splitWire(w)) === w`. */
export function joinWire(lines: readonly WireLine[]): string {
  const endings: Record<LineEnding, string> = { CRLF: '\r\n', LF: '\n', CR: '\r', '': '' };
  return lines.map((l) => l.fields.join('\t') + endings[l.ending]).join('');
}
