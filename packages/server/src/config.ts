/**
 * Server configuration from environment variables, validated once at startup.
 * Every variable is documented in `.env.example` at the repository root.
 */
import { isIP } from 'node:net';
import type { SiteConfig } from '@gopherhole/adapter-web';
import { VERSION } from './version';

export interface ServerConfig {
  /** Address both listeners bind to. `undefined`: every interface (Node's default). */
  readonly bindAddress: string | undefined;
  readonly gopher: {
    /** TCP port the Gopher daemon listens on. */
    readonly port: number;
    /** Host and port written into menu items: what clients connect back to. */
    readonly publicHost: string;
    readonly publicPort: number;
    /** Requests per minute per client address. 0 turns the limit off. */
    readonly rateLimit: number;
    /** Expect a PROXY protocol v1 header from a TCP proxy in front of the daemon. */
    readonly proxyProtocol: boolean;
  };
  readonly http: {
    readonly port: number;
    /** Requests per minute per client address on the API, `/mcp`, `/demo` and `/bench`. 0 turns it off. */
    readonly rateLimit: number;
    /** Take the client address from the last `X-Forwarded-For` entry. */
    readonly trustProxy: boolean;
  };
  /** The allowlist of remote sites. The demo site is always served besides these. */
  readonly sites: readonly SiteConfig[];
  /** Sent upstream. Names the project and, when configured, its repository URL. */
  readonly userAgent: string;
}

export type Env = Readonly<Record<string, string | undefined>>;

export type ConfigResult = { readonly ok: true; readonly config: ServerConfig } | { readonly ok: false; readonly errors: readonly string[] };

/**
 * Used when `ALLOWED_HOSTS` is not set: the candidate sites from product.md, each with a
 * start page that suits a first look. Run the gateway with your own list after checking
 * each site's robots.txt and terms.
 */
export const DEFAULT_ALLOWED_HOSTS =
  'en.wikipedia.org/wiki/Gopher_(protocol),' +
  'developer.mozilla.org/en-US/docs/Web/HTTP,' +
  'docs.python.org/3/,' +
  'www.rfc-editor.org/rfc/rfc1436.html,' +
  'kiro.dev/docs/';

/** Pseudo-hostname of the bundled demo site. */
export const DEMO_HOST = 'demo';

const HOSTNAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const PUBLIC_HOST = /^[A-Za-z0-9.:-]{1,253}$/;
const PATH = /^\/[^\s#\u0000-\u001F\u007F]*$/;

function show(value: string): string {
  const clean = value.replace(/[\u0000-\u001F\u007F]/g, '?');
  return JSON.stringify(clean.length > 80 ? `${clean.slice(0, 77)}...` : clean);
}

export function loadConfig(env: Env): ConfigResult {
  const errors: string[] = [];
  const raw = (name: string): string | undefined => {
    const value = env[name];
    return value === undefined || value.trim() === '' ? undefined : value.trim();
  };

  const integer = (name: string, fallback: number, min: number, max: number): number => {
    const value = raw(name);
    if (value === undefined) return fallback;
    if (!/^\d{1,9}$/.test(value) || Number(value) < min || Number(value) > max) {
      errors.push(`${name} must be an integer from ${min} to ${max} (got ${show(value)}).`);
      return fallback;
    }
    return Number(value);
  };

  const boolean = (name: string, fallback: boolean): boolean => {
    const value = raw(name)?.toLowerCase();
    if (value === undefined) return fallback;
    if (['1', 'true', 'yes', 'on'].includes(value)) return true;
    if (['0', 'false', 'no', 'off'].includes(value)) return false;
    errors.push(`${name} must be true or false (got ${show(value)}).`);
    return fallback;
  };

  const gopherPort = integer('GOPHER_PORT', 7070, 0, 65535);
  const httpPort = integer('PORT', 8080, 0, 65535);
  const publicPort = integer('GOPHER_PUBLIC_PORT', gopherPort === 0 ? 70 : gopherPort, 1, 65535);

  let publicHost = raw('GOPHER_PUBLIC_HOST') ?? 'localhost';
  if (!PUBLIC_HOST.test(publicHost)) {
    errors.push(`GOPHER_PUBLIC_HOST must be a hostname or an IP address (got ${show(publicHost)}).`);
    publicHost = 'localhost';
  }

  let bindAddress = raw('BIND_ADDRESS');
  if (bindAddress !== undefined && isIP(bindAddress) === 0 && bindAddress !== 'localhost') {
    errors.push(`BIND_ADDRESS must be an IP address such as 0.0.0.0, :: or 127.0.0.1 (got ${show(bindAddress)}).`);
    bindAddress = undefined;
  }

  const sites = parseAllowedHosts(env.ALLOWED_HOSTS ?? DEFAULT_ALLOWED_HOSTS, errors);

  const repoUrl = raw('REPO_URL');
  let userAgent = `Gopherhole/${VERSION}`;
  if (repoUrl !== undefined) {
    const problem = repoUrlProblem(repoUrl);
    if (problem !== null) errors.push(`REPO_URL ${problem} (got ${show(repoUrl)}).`);
    else userAgent += ` (+${repoUrl})`;
  }

  const config: ServerConfig = {
    bindAddress,
    gopher: {
      port: gopherPort,
      publicHost,
      publicPort,
      rateLimit: integer('GOPHER_RATE_LIMIT', 60, 0, 100_000),
      proxyProtocol: boolean('GOPHER_PROXY_PROTOCOL', false),
    },
    http: {
      port: httpPort,
      rateLimit: integer('HTTP_RATE_LIMIT', 120, 0, 100_000),
      trustProxy: boolean('TRUST_PROXY', false),
    },
    sites,
    userAgent,
  };
  return errors.length === 0 ? { ok: true, config } : { ok: false, errors };
}

function repoUrlProblem(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return 'must be an absolute https:// URL';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'must be an absolute https:// URL';
  // The User-Agent never carries an email address or credentials.
  if (value.includes('@') || url.username !== '' || url.password !== '') return 'must not contain "@" (no email addresses or credentials)';
  if (/[\s\u0000-\u001F\u007F()]/.test(value)) return 'must not contain spaces, parentheses or control characters';
  return null;
}

/**
 * `ALLOWED_HOSTS`: comma-separated entries, each `host` or `host/start/path`.
 * Empty or `none` means no remote sites (the demo site is still served).
 */
export function parseAllowedHosts(value: string, errors: string[]): SiteConfig[] {
  const trimmed = value.trim();
  if (trimmed === '' || trimmed.toLowerCase() === 'none') return [];
  const sites: SiteConfig[] = [];
  const seen = new Set<string>();
  for (const part of trimmed.split(',')) {
    const entry = part.trim();
    if (entry === '') continue;
    const prefix = `ALLOWED_HOSTS entry ${show(entry)}`;
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(entry)) {
      errors.push(`${prefix}: write the hostname without a scheme, for example en.wikipedia.org/wiki/Main_Page.`);
      continue;
    }
    const slash = entry.indexOf('/');
    const host = (slash < 0 ? entry : entry.slice(0, slash)).toLowerCase();
    const startPath = slash < 0 ? '/' : entry.slice(slash);
    if (host === DEMO_HOST) {
      errors.push(`${prefix}: "demo" is the bundled demo site, which is always served.`);
      continue;
    }
    if (!HOSTNAME.test(host)) {
      errors.push(`${prefix}: ${show(host)} is not a hostname with at least one dot.`);
      continue;
    }
    if (!PATH.test(startPath)) {
      errors.push(`${prefix}: the start path must not contain spaces, "#" or control characters.`);
      continue;
    }
    if (seen.has(host)) {
      errors.push(`${prefix}: ${host} is listed more than once.`);
      continue;
    }
    seen.add(host);
    sites.push({ host, startPath });
  }
  return sites;
}
