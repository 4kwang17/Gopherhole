/**
 * The one gateway every arm reads through, so all three arms work from the same bytes:
 * `source` for the two baselines, the agent tools (which call `resolve`) for Gopherhole,
 * one cache entry per page.
 */
import { createGateway, type Gateway, type GatewayDeps, type LocalSite } from '@gopherhole/adapter-web';
import { demoSite } from '@gopherhole/demo-site';
import { CACHE_TTL_MS, DEMO_HOST, GOPHER_HOST, GOPHER_PORT, REAL_SITES, USER_AGENT } from './config';

export interface BenchGatewayOptions {
  /** Network seams. Tests pass `offlineDeps` so nothing can leave the machine. */
  readonly deps?: GatewayDeps;
  /** Replaces the demo site, for tests that count or alter its fetches. */
  readonly demo?: LocalSite;
}

export function createBenchGateway(options: BenchGatewayOptions = {}): Gateway {
  return createGateway(
    {
      sites: REAL_SITES,
      localSites: { [DEMO_HOST]: options.demo ?? demoSite },
      gopherHost: GOPHER_HOST,
      gopherPort: GOPHER_PORT,
      userAgent: USER_AGENT,
      cacheTtlMs: CACHE_TTL_MS,
    },
    options.deps ?? {},
  );
}

/** Gateway seams that refuse every network access. For tests and for the demo-only commands. */
export const offlineDeps: GatewayDeps = {
  lookup: () => Promise.reject(new Error('bench: network access is disabled here')),
  transport: () => Promise.reject(new Error('bench: network access is disabled here')),
};
