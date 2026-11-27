/**
 * Public contract of @gopherhole/adapter-web. packages/server and bench are built
 * against it. The selector scheme it implements is described in .kiro/steering/api.md.
 */
import type { Menu, PageStats, TextDocument } from '@gopherhole/core';

/** A site the gateway fetches over HTTPS. */
export interface SiteConfig {
  /** Exact hostname, lower case, for example `en.wikipedia.org`. */
  readonly host: string;
  /** Path the root menu links to. Default `/`. */
  readonly startPath?: string;
  /** Text shown in the root menu. Default: the hostname. */
  readonly label?: string;
}

/**
 * A site served from memory instead of the network (the bundled demo site).
 * Addressed by a pseudo-hostname without dots, for example `demo`.
 */
export interface LocalSite {
  readonly title: string;
  /** `pathAndQuery` starts with `/`. Must not throw; an unknown path returns status 404. */
  fetch(pathAndQuery: string): { status: number; html: string } | Promise<{ status: number; html: string }>;
}

export interface GatewayConfig {
  /** The allowlist. Nothing outside it is ever fetched. */
  readonly sites: readonly SiteConfig[];
  /** Keyed by pseudo-hostname. */
  readonly localSites?: Readonly<Record<string, LocalSite>>;
  /** Public Gopher address of the gateway, written into menu items. */
  readonly gopherHost: string;
  readonly gopherPort: number;
  /** Sent upstream. Names the project and its repository URL; never a personal email. */
  readonly userAgent: string;
  /** Defaults follow .kiro/steering/tech.md. */
  readonly cacheTtlMs?: number;
  readonly maxBodyBytes?: number;
  readonly timeoutMs?: number;
  readonly maxRedirects?: number;
}

export interface ResolveOptions {
  /** The search string of a type `7` request. */
  readonly search?: string;
  /** Token budget for the response. See `RenderOptions.maxTokens` in core. */
  readonly maxTokens?: number;
}

interface ResponseBase {
  /** The selector that was resolved, normalized. */
  readonly selector: string;
  /** The upstream URL the content came from, when there is one. */
  readonly sourceUrl?: string;
  /** Title of the page (for its root menu) or of the node, when the response is part of a page. */
  readonly title?: string;
  /** Selector of the root menu of the page this response belongs to, when it is part of a page. */
  readonly pageSelector?: string;
  /** Selector that continues a response the budget cut short. */
  readonly next?: string;
}

export interface MenuResponse extends ResponseBase {
  readonly kind: 'menu';
  readonly menu: Menu;
}

export interface TextResponse extends ResponseBase {
  readonly kind: 'text';
  readonly doc: TextDocument;
}

export type GatewayResponse = MenuResponse | TextResponse;

/** Numbers behind the bloat gauge for one page. */
export interface PageInspection {
  /** Selector of the page's root menu. */
  readonly selector: string;
  readonly url: string;
  readonly title: string;
  readonly stats: PageStats;
  /** Size of the page's root menu as served over Gopher, without a budget. */
  readonly menuBytes: number;
  readonly menuTokens: number;
}

export interface PageSource {
  readonly ok: true;
  /** Selector of the page's root menu. */
  readonly selector: string;
  /** The URL the HTML came from, after redirects. */
  readonly url: string;
  readonly html: string;
}

export interface PageSourceError {
  readonly ok: false;
  /** Short and human-readable, like the text of a type `3` item. */
  readonly error: string;
}

export interface Gateway {
  /**
   * Answers a Gopher request. Never rejects and never throws: every failure (unknown
   * selector, host not allowed, robots.txt, upstream error, timeout, oversized body)
   * becomes a menu holding a type `3` item.
   */
  resolve(selector: string, options?: ResolveOptions): Promise<GatewayResponse>;
  /**
   * Stats for the page behind a selector (any node of the page works).
   * `null` when the selector is not a page or the page could not be fetched.
   */
  inspect(selector: string): Promise<PageInspection | null>;
  /**
   * Normalizes what a person or an agent typed: a selector, or an http(s) URL of a
   * site the gateway serves. Returns the selector, or `null` when it is not served.
   */
  toSelector(urlOrSelector: string): string | null;
  /**
   * The raw HTML of the page behind a selector or URL, exactly as the gateway fetched it:
   * same allowlist, same safety rules, same cache entry as `resolve`. The benchmark's
   * baseline arms use it so that every arm works from the same bytes. Never rejects.
   */
  source(urlOrSelector: string): Promise<PageSource | PageSourceError>;
  /** The resolved configuration, defaults filled in. */
  readonly config: Required<Omit<GatewayConfig, 'localSites'>> & Pick<GatewayConfig, 'localSites'>;
}
