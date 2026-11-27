/**
 * robots.txt, per RFC 9309, evaluated for the product token `Gopherhole`.
 *
 * Fetched through the same guarded path as pages and cached per host.
 *   2xx                          parse it (the first 512 KB; RFC 9309 asks for at least 500 KiB)
 *   4xx other than 429           "unavailable": no rules, everything allowed (RFC 9309 2.3.1.3)
 *   429, 5xx, any other status,  "unreachable": the gateway assumes everything is disallowed
 *   or no answer at all            (RFC 9309 2.3.1.4) and retries after a short while.
 * "No answer" covers DNS failure, a private address, timeout, a redirect off the
 * allowlist or past the limit: the conservative reading of every failure is "keep out".
 */
import robotsParser from 'robots-parser';
import { createDeadline, raceSignal, type SetTimer } from './async';
import { GatewayError, showHost } from './errors';
import type { FetchResult } from './upstream';

export const ROBOTS_PRODUCT_TOKEN = 'Gopherhole';
export const ROBOTS_MAX_BYTES = 512 * 1024;

type Robot = ReturnType<typeof robotsParser>;

export type RobotsRules =
  | { readonly kind: 'allow-all' }
  | { readonly kind: 'unreachable' }
  | { readonly kind: 'parsed'; readonly robot: Robot };

export interface RobotsOptions {
  /** Fetches `https://<host>/robots.txt` through the guarded path. */
  readonly fetch: (url: URL, signal: AbortSignal) => Promise<FetchResult>;
  readonly now: () => number;
  readonly setTimer: SetTimer;
  readonly timeoutMs: number;
  /** How long a fetched robots.txt (or a 4xx) is trusted. */
  readonly ttlMs: number;
  /** How long an unreachable robots.txt keeps the host closed before a retry. */
  readonly unreachableTtlMs: number;
  readonly maxHosts: number;
}

export interface RobotsCache {
  /** Resolves when robots.txt allows `url`; otherwise rejects with a GatewayError. */
  check(url: URL, signal: AbortSignal): Promise<void>;
  /** The rules for a host, fetching them if needed. Never rejects. */
  rules(host: string): Promise<RobotsRules>;
}

export function interpretRobots(robotsUrl: string, result: FetchResult): RobotsRules {
  const { status } = result;
  if (status >= 200 && status <= 299) {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(result.body);
    return { kind: 'parsed', robot: robotsParser(robotsUrl, text) };
  }
  if (status >= 400 && status <= 499 && status !== 429) return { kind: 'allow-all' };
  return { kind: 'unreachable' };
}

export function isAllowedBy(rules: RobotsRules, url: string): boolean {
  switch (rules.kind) {
    case 'allow-all':
      return true;
    case 'unreachable':
      return false;
    case 'parsed':
      // `undefined` means the URL is not covered by this file: refuse rather than guess.
      return rules.robot.isAllowed(url, ROBOTS_PRODUCT_TOKEN) === true;
  }
}

export function createRobotsCache(options: RobotsOptions): RobotsCache {
  const entries = new Map<string, { rules: RobotsRules; expires: number }>();
  const inflight = new Map<string, Promise<RobotsRules>>();

  const store = (host: string, rules: RobotsRules, ttl: number) => {
    if (ttl <= 0) return;
    entries.delete(host);
    entries.set(host, { rules, expires: options.now() + ttl });
    while (entries.size > options.maxHosts) {
      const oldest = entries.keys().next();
      if (oldest.done) break;
      entries.delete(oldest.value);
    }
  };

  const load = async (host: string): Promise<RobotsRules> => {
    const robotsUrl = `https://${host}/robots.txt`;
    const deadline = createDeadline(
      options.timeoutMs,
      options.setTimer,
      () => new GatewayError('timeout', 'robots.txt did not arrive in time.'),
    );
    try {
      const result = await options.fetch(new URL(robotsUrl), deadline.signal);
      const rules = interpretRobots(robotsUrl, result);
      store(host, rules, rules.kind === 'unreachable' ? options.unreachableTtlMs : options.ttlMs);
      return rules;
    } catch (error) {
      const cacheable = !(error instanceof GatewayError) || error.cacheable;
      const rules: RobotsRules = { kind: 'unreachable' };
      store(host, rules, cacheable ? options.unreachableTtlMs : 0);
      return rules;
    } finally {
      deadline.cancel();
    }
  };

  const rules = (host: string): Promise<RobotsRules> => {
    const hit = entries.get(host);
    if (hit !== undefined) {
      if (hit.expires > options.now()) return Promise.resolve(hit.rules);
      entries.delete(host);
    }
    const pending = inflight.get(host);
    if (pending !== undefined) return pending;
    const started = load(host).finally(() => inflight.delete(host));
    inflight.set(host, started);
    return started;
  };

  return {
    rules,
    async check(url, signal) {
      const found = await raceSignal(rules(url.hostname), signal);
      if (isAllowedBy(found, url.href)) return;
      const host = showHost(url.hostname);
      throw found.kind === 'unreachable'
        ? new GatewayError('robots-unreachable', `Cannot read robots.txt of ${host}; staying out.`)
        : new GatewayError('robots-denied', `robots.txt of ${host} disallows this page.`);
    },
  };
}
