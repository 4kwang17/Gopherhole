/**
 * The guarded fetch: the only path by which the gateway talks to another server.
 *
 * For every hop, the first request and each redirect alike:
 *   1. the URL must be HTTPS, on an allowlisted host, default port, no credentials;
 *   2. an optional `beforeHop` check runs (robots.txt for page fetches);
 *   3. the hostname is resolved and every address must be public (see address.ts);
 *   4. the transport connects only to those checked addresses, never resolving again;
 *   5. the body is read under a byte cap while it streams.
 * GET only, no cookies, no credentials. A per-host limit keeps us polite.
 */
import { isPublicAddress } from './address';
import { raceSignal, type HostLimiter } from './async';
import { GatewayError, showHost } from './errors';

export interface ResolvedAddress {
  readonly address: string;
  readonly family: 4 | 6;
}

/** Resolves a hostname to all of its addresses. */
export type LookupFn = (hostname: string) => Promise<readonly ResolvedAddress[]>;

export interface UpstreamRequest {
  /** Absolute `https:` URL. Its hostname is used for TLS (SNI and certificate) and `Host`. */
  readonly url: string;
  /** The addresses that passed the guard. The transport must connect to one of these and nothing else. */
  readonly addresses: readonly ResolvedAddress[];
  readonly headers: Readonly<Record<string, string>>;
  readonly signal: AbortSignal;
}

export interface UpstreamResponse {
  readonly status: number;
  /** Header names in lower case. */
  readonly headers: Readonly<Record<string, string | readonly string[] | undefined>>;
  readonly body: AsyncIterable<Uint8Array>;
  /** Releases the connection. Called once the gateway is done, whether or not it read the body. */
  close(): void;
}

/** Sends one GET request without following redirects. */
export type Transport = (request: UpstreamRequest) => Promise<UpstreamResponse>;

export interface UpstreamEnv {
  readonly isAllowedHost: (host: string) => boolean;
  readonly lookup: LookupFn;
  readonly transport: Transport;
  readonly limiter: HostLimiter;
  readonly userAgent: string;
  readonly maxRedirects: number;
}

export interface FetchOptions {
  readonly signal: AbortSignal;
  readonly maxBytes: number;
  /** `error` fails on a body past `maxBytes`; `truncate` keeps the first `maxBytes`. */
  readonly overflow: 'error' | 'truncate';
  readonly accept: string;
  /** Runs before each hop's request; throws to refuse it. */
  readonly beforeHop?: (url: URL, signal: AbortSignal) => Promise<void>;
}

export interface FetchResult {
  readonly url: URL;
  readonly status: number;
  readonly headers: UpstreamResponse['headers'];
  readonly body: Uint8Array;
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

export function header(headers: UpstreamResponse['headers'], name: string): string | undefined {
  const value = headers[name];
  if (value === undefined) return undefined;
  return typeof value === 'string' ? value : value[0];
}

/** Checks a URL against the allowlist rules. Throws a GatewayError when it may not be fetched. */
export function checkUrl(url: URL, isAllowedHost: (host: string) => boolean, redirected: boolean): void {
  if (url.protocol !== 'https:') {
    throw new GatewayError('bad-redirect', 'The page redirects to an address without HTTPS. Refused.');
  }
  if (url.username !== '' || url.password !== '' || url.port !== '' || !isAllowedHost(url.hostname)) {
    const host = showHost(url.hostname);
    throw redirected
      ? new GatewayError('bad-redirect', `The page redirects to ${host}, which is not served here.`)
      : new GatewayError('not-served', `The gateway does not serve ${host}.`);
  }
}

/** Resolves the hostname and refuses it unless every address is public. */
export async function checkedAddresses(host: string, env: UpstreamEnv, signal: AbortSignal): Promise<ResolvedAddress[]> {
  let found: readonly ResolvedAddress[];
  try {
    found = await raceSignal(Promise.resolve().then(() => env.lookup(host)), signal);
  } catch (error) {
    if (signal.aborted) throw signal.reason;
    void error;
    throw new GatewayError('dns', `Could not find ${showHost(host)}.`);
  }
  const addresses = found.filter(
    (a) => a !== null && typeof a === 'object' && typeof a.address === 'string' && (a.family === 4 || a.family === 6),
  );
  if (addresses.length === 0 || addresses.length !== found.length) {
    throw new GatewayError('dns', `Could not find ${showHost(host)}.`);
  }
  // One private answer refuses the host: a mixed answer is how DNS rebinding starts.
  if (!addresses.every((a) => isPublicAddress(a.address) && a.address.includes(':') === (a.family === 6))) {
    throw new GatewayError('private-address', `${showHost(host)} points to a private address. Refused.`);
  }
  return addresses.map((a) => ({ address: a.address, family: a.family }));
}

/** Reads a body under a byte cap, giving up as soon as the signal aborts. */
export async function readBody(
  response: UpstreamResponse,
  maxBytes: number,
  overflow: 'error' | 'truncate',
  signal: AbortSignal,
): Promise<Uint8Array> {
  const tooLarge = () =>
    new GatewayError('too-large', `The page is larger than ${formatBytes(maxBytes)}; not read.`);
  const declared = Number(header(response.headers, 'content-length'));
  if (overflow === 'error' && Number.isFinite(declared) && declared > maxBytes) throw tooLarge();

  const chunks: Uint8Array[] = [];
  let total = 0;
  const iterator = response.body[Symbol.asyncIterator]();
  try {
    for (;;) {
      const step = await raceSignal(iterator.next(), signal);
      if (step.done) break;
      const chunk = step.value;
      if (total + chunk.byteLength > maxBytes) {
        if (overflow === 'error') throw tooLarge();
        chunks.push(chunk.subarray(0, maxBytes - total));
        total = maxBytes;
        break;
      }
      chunks.push(chunk);
      total += chunk.byteLength;
    }
  } finally {
    // Stop the source without waiting on it: a stalled stream must not hold us.
    Promise.resolve()
      .then(() => iterator.return?.())
      .catch(() => {});
  }
  const body = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    body.set(c, at);
    at += c.byteLength;
  }
  return body;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 && bytes % (1024 * 1024) === 0) return `${bytes / (1024 * 1024)} MB`;
  if (bytes >= 1024 && bytes % 1024 === 0) return `${bytes / 1024} KB`;
  return `${bytes} bytes`;
}

/**
 * GET with redirects followed by hand. Returns the first response that is not a
 * redirect. Throws a GatewayError on every refusal or failure.
 */
export async function guardedGet(start: URL, options: FetchOptions, env: UpstreamEnv): Promise<FetchResult> {
  const { signal } = options;
  let url = start;
  checkUrl(url, env.isAllowedHost, false);
  for (let redirects = 0; ; redirects++) {
    // The address check comes first so a private address is reported as such, not as
    // an unreadable robots.txt. The time until connecting does not matter: the
    // transport is pinned to these addresses and never resolves the name again.
    const addresses = await checkedAddresses(url.hostname, env, signal);
    if (options.beforeHop) await options.beforeHop(url, signal);
    const current = url;
    const hop = await env.limiter.run(url.hostname, signal, () => fetchOnce(current, addresses, options, env));
    if (hop.kind === 'done') return hop.result;
    if (redirects >= env.maxRedirects) {
      throw new GatewayError('too-many-redirects', `Too many redirects (more than ${env.maxRedirects}).`);
    }
    let next: URL;
    try {
      next = new URL(hop.location, url);
    } catch {
      throw new GatewayError('bad-redirect', 'The page redirects to an address that does not parse.');
    }
    next.hash = '';
    checkUrl(next, env.isAllowedHost, true);
    url = next;
  }
}

type Hop = { kind: 'done'; result: FetchResult } | { kind: 'redirect'; location: string };

async function fetchOnce(
  url: URL,
  addresses: readonly ResolvedAddress[],
  options: FetchOptions,
  env: UpstreamEnv,
): Promise<Hop> {
  const { signal } = options;
  const host = url.hostname;
  if (signal.aborted) throw signal.reason;

  const request: UpstreamRequest = {
    url: `${url.origin}${url.pathname}${url.search}`,
    addresses,
    headers: {
      'user-agent': env.userAgent,
      accept: options.accept,
      'accept-encoding': 'identity',
    },
    signal,
  };

  let response: UpstreamResponse;
  try {
    response = await raceSignal(
      Promise.resolve().then(() => env.transport(request)),
      signal,
      (late) => late.close(),
    );
  } catch (error) {
    if (signal.aborted) throw signal.reason;
    void error;
    throw new GatewayError('connect', `Could not connect to ${showHost(host)}.`);
  }

  try {
    const status = response.status;
    if (REDIRECTS.has(status)) {
      const location = header(response.headers, 'location');
      if (location !== undefined && location !== '') return { kind: 'redirect', location };
    }
    if (status < 200 || status > 299) {
      // Statuses other than 2xx carry no body we need.
      return { kind: 'done', result: { url, status, headers: response.headers, body: new Uint8Array(0) } };
    }
    const encoding = header(response.headers, 'content-encoding')?.trim().toLowerCase();
    if (encoding !== undefined && encoding !== '' && encoding !== 'identity') {
      throw new GatewayError('encoding', 'The site sent a compressed answer the gateway cannot read.');
    }
    let body: Uint8Array;
    try {
      body = await readBody(response, options.maxBytes, options.overflow, signal);
    } catch (error) {
      if (error instanceof GatewayError) throw error;
      if (signal.aborted) throw signal.reason;
      throw new GatewayError('connect', `The connection to ${showHost(host)} broke off.`);
    }
    return { kind: 'done', result: { url, status, headers: response.headers, body } };
  } finally {
    try {
      response.close();
    } catch {
      // nothing more to release
    }
  }
}
