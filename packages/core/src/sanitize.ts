/** Limits from .kiro/steering/gopher-protocol.md. */
export const LIMITS = {
  /** A display string holds fewer than this many Unicode code points. */
  displayCodePoints: 70,
  /** A selector is at most this many UTF-8 bytes. */
  selectorBytes: 255,
  /**
   * A host is at most this many UTF-8 bytes (RFC 1034 caps a domain name at 255 octets).
   * `renderNode` refuses a longer `RenderOptions.host`; the budget arithmetic relies on it.
   */
  hostBytes: 255,
  maxPort: 65535,
} as const;

const FORBIDDEN_ALL = /[\t\r\n\0]/g;
const FORBIDDEN_ANY = /[\t\r\n\0]/;

/** Removes TAB, CR, LF and NUL. Used on every type, display string, selector and host. */
export function sanitizeField(value: string): string {
  return value.replace(FORBIDDEN_ALL, '');
}

/** True when the string holds TAB, CR, LF or NUL. */
export function hasForbidden(value: string): boolean {
  return FORBIDDEN_ANY.test(value);
}

/** Number of Unicode code points. A lone surrogate counts as one. */
export function codePointLength(value: string): number {
  let n = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < value.length) {
      const d = value.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) i++;
    }
    n++;
  }
  return n;
}

/**
 * Shortens `value` to at most `max` code points. When it had to cut, the result ends
 * with an ellipsis (counted in `max`) and trailing spaces before the ellipsis are removed.
 * Never splits a surrogate pair.
 */
export function clampCodePoints(value: string, max: number): string {
  if (max <= 0) return '';
  if (value.length <= max) return value; // UTF-16 length bounds the code point count
  if (codePointLength(value) <= max) return value;
  let out = '';
  let n = 0;
  for (const ch of value) {
    if (n === max - 1) break;
    out += ch;
    n++;
  }
  return out.trimEnd() + '…';
}

/**
 * Sanitizes a display string and shortens it to fit `LIMITS.displayCodePoints`,
 * ending with an ellipsis when it was cut. Never splits a surrogate pair.
 */
export function clampDisplay(value: string): string {
  return clampCodePoints(sanitizeField(value), LIMITS.displayCodePoints - 1);
}
