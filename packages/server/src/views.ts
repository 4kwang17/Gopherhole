/** Gateway responses to the JSON shapes of api-types.ts. */
import { estimateTokens, MIN_BUDGET_TOKENS, serializeMenu, serializeText } from '@gopherhole/core';
import type { Gateway, GatewayResponse, PageInspection } from '@gopherhole/adapter-web';
import type { InfoView, InspectView, ResolveView, SiteView } from './api-types';
import { DEMO_HOST } from './config';
import { VERSION } from './version';

/** Path prefix the demo site is served under on the HTTP port. Its links are relative, so the trailing slash matters. */
export const DEMO_PREFIX = `/${DEMO_HOST}/`;

/**
 * Where a person can see a page: an `https://` URL as it is, and the demo site's
 * pseudo-URL `https://demo/<path>` as `/demo/<path>` on this server.
 */
export function publicUrl(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (parsed.protocol === 'https:' && parsed.hostname === DEMO_HOST && parsed.port === '') {
    return `${DEMO_PREFIX}${parsed.pathname.replace(/^\//, '')}${parsed.search}${parsed.hash}`;
  }
  return url;
}

export function wireOf(response: GatewayResponse): string {
  return response.kind === 'menu' ? serializeMenu(response.menu) : serializeText(response.doc);
}

export function resolveView(response: GatewayResponse): ResolveView {
  const wire = wireOf(response);
  const base = {
    selector: response.selector,
    ...(response.sourceUrl === undefined ? {} : { sourceUrl: publicUrl(response.sourceUrl) }),
    ...(response.title === undefined ? {} : { title: response.title }),
    ...(response.pageSelector === undefined ? {} : { page: response.pageSelector }),
    wire,
    bytes: Buffer.byteLength(wire, 'utf8'),
    tokens: estimateTokens(wire),
    ...(response.next === undefined ? {} : { next: response.next }),
  };
  return response.kind === 'menu'
    ? { kind: 'menu', ...base, items: response.menu.items }
    : { kind: 'text', ...base, lines: response.doc.lines };
}

export function inspectView(inspection: PageInspection): InspectView {
  const { stats } = inspection;
  return {
    selector: inspection.selector,
    url: publicUrl(inspection.url),
    title: inspection.title,
    raw: { bytes: stats.rawBytes, tokens: stats.rawTokens },
    parts: { code: stats.codeTokens, boilerplate: stats.boilerplateTokens, content: stats.contentTokens },
    menu: { bytes: inspection.menuBytes, tokens: inspection.menuTokens },
  };
}

export function infoView(gateway: Gateway): InfoView {
  const { config } = gateway;
  const remote: SiteView[] = config.sites.map((site) => {
    const startPath = site.startPath ?? '/';
    return {
      host: site.host,
      label: site.label ?? site.host,
      selector: gateway.toSelector(`https://${site.host}${startPath}`) ?? site.host,
      local: false,
    };
  });
  const local: SiteView[] = Object.entries(config.localSites ?? {}).map(([host, site]) => ({
    host,
    label: site.title,
    selector: gateway.toSelector(`https://${host}/`) ?? `${host}/`,
    local: true,
  }));
  return {
    name: 'gopherhole',
    version: VERSION,
    gopherHost: config.gopherHost,
    gopherPort: config.gopherPort,
    sites: [...local, ...remote],
    minBudgetTokens: MIN_BUDGET_TOKENS,
  };
}
