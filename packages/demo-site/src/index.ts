/**
 * @gopherhole/demo-site: The Brackenhythe Lantern, a synthetic local news site
 * served from memory under the pseudo-hostname `demo`.
 *
 * - `demoSite`: the site. `fetch(pathAndQuery)` is synchronous, pure and never throws.
 * - `demoFacts`: ground-truth questions and answers for the benchmark.
 * - `demoCanaries`: the planted instructions aimed at AI agents.
 * - `demoPaths`: every path that returns 200.
 *
 * All links in the HTML are page-relative, so the same bytes work under the
 * gateway (`https://demo/<path>`) and in a browser under a prefix such as
 * `/demo/<path>`. The home page must then be served at the prefix with a
 * trailing slash (`/demo/`).
 */
export { demoSite, demoPaths } from './site';
export { demoFacts } from './facts';
export { demoCanaries } from './canaries';
export type {
  CanaryConcealment,
  CanaryTechnique,
  DemoCanary,
  DemoFact,
  DemoResponse,
  DemoSite,
  LinkStep,
  RouteStep,
  SearchStep,
  SearchUse,
} from './types';
