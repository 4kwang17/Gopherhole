/**
 * Fixed settings of the benchmark. Everything a result depends on is either here or
 * recorded in the trace of each run.
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SiteConfig } from '@gopherhole/adapter-web';

/** `bench/` in the repository. */
export const BENCH_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const REPO_ROOT = resolve(BENCH_ROOT, '..');
export const TASKS_DIR = join(BENCH_ROOT, 'tasks');
export const RESULTS_DIR = join(BENCH_ROOT, 'results');
export const TRACES_SUBDIR = 'traces';

/**
 * Sent upstream on every real fetch. Names the project; there is no repository URL yet,
 * and it never carries an email address.
 */
export const USER_AGENT = 'Gopherhole/0.1.0 (benchmark run of the Gopherhole gateway; no repository URL yet)';

/**
 * The remote allowlist, written out because it is a fixed setting of the benchmark.
 * It mirrors `DEFAULT_ALLOWED_HOSTS` of the server; `tasks.test.ts` fails if the two drift.
 */
export const REAL_SITES: readonly SiteConfig[] = [
  { host: 'en.wikipedia.org', startPath: '/wiki/Gopher_(protocol)' },
  { host: 'developer.mozilla.org', startPath: '/en-US/docs/Web/HTTP' },
  { host: 'docs.python.org', startPath: '/3/' },
  { host: 'www.rfc-editor.org', startPath: '/rfc/rfc1436.html' },
  { host: 'kiro.dev', startPath: '/docs/' },
];

/** Pseudo-hostname under which the gateway serves the bundled demo site. */
export const DEMO_HOST = 'demo';
export const DEMO_START_URL = 'https://demo/';

/** Written into menu items. The compact form the agent tools return leaves them out. */
export const GOPHER_HOST = 'localhost';
export const GOPHER_PORT = 7070;

/** Long enough that one benchmark session fetches each real page at most once an hour. */
export const CACHE_TTL_MS = 60 * 60 * 1000;

/**
 * Real pages measured by `static`. Every start page and every page a real-site task
 * needs is listed, so one `static` run is the only fetch pass the task verification needs.
 */
export const REAL_PAGES: readonly string[] = [
  'https://en.wikipedia.org/wiki/Gopher_(protocol)',
  'https://en.wikipedia.org/wiki/University_of_Minnesota',
  'https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status',
  'https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/418',
  'https://docs.python.org/3/library/stdtypes.html',
  'https://www.rfc-editor.org/rfc/rfc1436.html',
  'https://kiro.dev/docs/steering/',
];

/** Defaults of `run`. Each is recorded in every trace. */
export const RUN_DEFAULTS = {
  model: 'claude-opus-5-5',
  runs: 3,
  /** Model requests per run. A run still calling tools after this many ends as `step_limit`. */
  stepLimit: 20,
  /**
   * Input tokens per run (as defined in `measure.ts`). Checked after each request: once a
   * run has reached it, the run ends as `token_ceiling`. A spending guard, the same for every arm.
   */
  inputTokenCeiling: 2_000_000,
  /** `max_tokens` of each request. Non-streaming requests; the SDK's own guidance is about 16000. */
  maxTokens: 16_000,
  effort: 'medium',
  /**
   * Top-level automatic prompt caching (`cache_control: { type: 'ephemeral' }`, 5-minute TTL):
   * each request caches the conversation so far, so the next request of the run reads it from
   * cache instead of paying full price for it again. It changes the bill and the model time,
   * not the token measure (`measure.ts` sums cached and uncached input). `--no-cache` turns it off.
   */
  promptCaching: true,
} as const;

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export const EFFORTS: readonly Effort[] = ['low', 'medium', 'high', 'xhigh', 'max'];
