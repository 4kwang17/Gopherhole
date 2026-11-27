/**
 * Links to the page a response was compiled from.
 *
 * `sourceUrl` (and `InspectView.url`) is either an `https://` URL of an
 * allowlisted site, or a page of a bundled synthetic site. A bundled page may
 * arrive as a same-origin path (`/demo/<path>`) or as its pseudo-URL
 * (`https://demo/<path>`, see .kiro/steering/api.md); both open the original
 * HTML that the gateway serves at `/demo/<path>`.
 */
import type { InfoView } from '@gopherhole/server/api-types';

export interface SourceLink {
  readonly href: string;
  /** True for a page of a bundled synthetic site, served by the gateway itself. */
  readonly local: boolean;
}

/** Pseudo-hostnames of the bundled sites. `demo` until /api/info says otherwise. */
export function localHosts(info: InfoView | null): readonly string[] {
  if (info === null) return ['demo'];
  return info.sites.filter((site) => site.local).map((site) => site.host.toLowerCase());
}

export function sourceLink(url: string | undefined, locals: readonly string[]): SourceLink | null {
  if (url === undefined || url === '') return null;
  if (url.startsWith('/') && !url.startsWith('//')) return { href: url, local: true };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  const host = parsed.hostname.toLowerCase();
  if (locals.includes(host)) {
    return { href: `/${host}${parsed.pathname}${parsed.search}${parsed.hash}`, local: true };
  }
  return { href: parsed.href, local: false };
}
