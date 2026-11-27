/**
 * What a person typed or pasted into the selector field: a Gopher selector, or
 * an address. `/api/resolve` accepts an `https://` URL of a served site and
 * returns the normalized selector, so a served address is passed through; an
 * address on any other host is refused here, with a plain message, before any
 * request is made.
 */
import type { InfoView } from '@gopherhole/server/api-types';
import { parseRoute } from './route';

export type Address =
  | { readonly kind: 'selector'; readonly selector: string }
  | { readonly kind: 'not-served'; readonly host: string }
  | { readonly kind: 'invalid'; readonly message: string };

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;

/**
 * @param served hostnames the gateway serves (from /api/info), or null when unknown:
 *               then every https address goes to the gateway, which answers with an error menu.
 * @param ownOrigin the client's own origin, so links copied from this client work too.
 */
export function readAddress(input: string, served: readonly string[] | null, ownOrigin?: string): Address {
  const text = input.trim();
  // `URL:` selectors belong to h items: links the gateway never fetches.
  if (text.startsWith('URL:')) {
    return { kind: 'invalid', message: 'URL: selectors point outside the gateway and cannot be opened here.' };
  }
  if (!SCHEME.test(text)) return { kind: 'selector', selector: text };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { kind: 'invalid', message: 'That address could not be read. Paste a full https:// address.' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { kind: 'invalid', message: `Only https:// addresses can be opened, not ${url.protocol}// ones.` };
  }

  // A link copied from this client, or to a bundled site's original page on this server.
  if (ownOrigin !== undefined && url.origin === ownOrigin) {
    const route = parseRoute(url.search);
    if (route.view === 'browse' && url.searchParams.has('s')) return { kind: 'selector', selector: route.selector };
    const local = /^\/([a-z0-9-]+)(\/.*)?$/i.exec(url.pathname);
    const host = local?.[1]?.toLowerCase();
    if (host !== undefined && (served === null || served.includes(host))) {
      return { kind: 'selector', selector: `${host}${local?.[2] ?? ''}${url.search}` };
    }
  }

  const host = url.hostname.toLowerCase();
  if (served !== null && !served.includes(host)) return { kind: 'not-served', host };
  // The gateway fetches over HTTPS only.
  url.protocol = 'https:';
  return { kind: 'selector', selector: url.href };
}

export function servedHosts(info: InfoView | null): readonly string[] | null {
  return info === null ? null : info.sites.map((site) => site.host.toLowerCase());
}

/** "en.wikipedia.org, www.rfc-editor.org and demo (a synthetic site bundled with the gateway)". */
export function describeServed(info: InfoView): string {
  const names = info.sites.map((site) =>
    site.local ? `${site.host} (a synthetic site bundled with the gateway)` : site.host,
  );
  if (names.length === 0) return 'no sites';
  if (names.length === 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1] ?? ''}`;
}
