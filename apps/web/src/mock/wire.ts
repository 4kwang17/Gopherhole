/**
 * DEVELOPMENT ONLY. A minimal Gopher serializer so the mock can return a `wire`
 * field that matches its items. The real one lives in @gopherhole/core; the client
 * never imports core's runtime code.
 */
import type { MenuItem } from '@gopherhole/core';
import type { MenuView, TextView } from '@gopherhole/server/api-types';

export const MOCK_HOST = 'localhost';
export const MOCK_PORT = 7070;

const clean = (value: string) => value.replace(/[\t\r\n\0]/g, '');

export function serializeMenu(items: readonly MenuItem[]): string {
  return (
    items
      .map((i) => `${clean(i.type)}${clean(i.display)}\t${clean(i.selector)}\t${clean(i.host)}\t${String(i.port)}\r\n`)
      .join('') + '.\r\n'
  );
}

export function serializeText(lines: readonly string[]): string {
  return lines.map((l) => (l.startsWith('.') ? `.${l}` : l) + '\r\n').join('') + '.\r\n';
}

export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** Same rule as the project's estimator: ceil(UTF-8 bytes / 4). */
export function estimate(text: string): number {
  return Math.ceil(byteLength(text) / 4);
}

/** Optional fields of a response, as the server sets them. */
export interface ViewExtras {
  readonly sourceUrl?: string;
  readonly title?: string;
  readonly page?: string;
}

export function menuView(selector: string, items: readonly MenuItem[], extras: ViewExtras = {}): MenuView {
  const wire = serializeMenu(items);
  return { kind: 'menu', selector, items, wire, bytes: byteLength(wire), tokens: estimate(wire), ...extras };
}

export function textView(selector: string, lines: readonly string[], extras: ViewExtras = {}): TextView {
  const wire = serializeText(lines);
  return { kind: 'text', selector, lines, wire, bytes: byteLength(wire), tokens: estimate(wire), ...extras };
}

export const info = (display: string): MenuItem => ({ type: 'i', display, selector: 'fake', host: '(NULL)', port: 0 });
export const dir = (display: string, selector: string): MenuItem => ({ type: '1', display, selector, host: MOCK_HOST, port: MOCK_PORT });
export const doc = (display: string, selector: string): MenuItem => ({ type: '0', display, selector, host: MOCK_HOST, port: MOCK_PORT });
export const find = (display: string, selector: string): MenuItem => ({ type: '7', display, selector, host: MOCK_HOST, port: MOCK_PORT });
export const out = (display: string, url: string): MenuItem => ({ type: 'h', display, selector: `URL:${url}`, host: MOCK_HOST, port: MOCK_PORT });
export const error = (display: string): MenuItem => ({ type: '3', display, selector: '', host: 'error.host', port: 1 });
