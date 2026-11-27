/**
 * In-memory cache of loaded pages.
 *
 * - Successes live for `ttlMs`; failures for the shorter `failureTtlMs`, so a broken URL
 *   cannot be used to hammer a site. Failures marked not cacheable are not kept.
 * - Bounded by entry count and by total weight; the least recently used entry goes first.
 * - Concurrent requests for the same key share one load.
 */
import { GatewayError } from './errors';

export type LoadResult<V> = { readonly ok: true; readonly value: V } | { readonly ok: false; readonly error: GatewayError };

export interface CacheOptions<V> {
  readonly now: () => number;
  readonly ttlMs: number;
  readonly failureTtlMs: number;
  readonly maxEntries: number;
  /** Upper bound on the summed weight of the values kept. */
  readonly maxWeight: number;
  readonly weigh: (value: V) => number;
}

export interface PageCache<V> {
  /** Returns the cached result for `key`, or runs `load` (once for all concurrent callers). Never rejects. */
  get(key: string, load: () => Promise<V>): Promise<LoadResult<V>>;
  readonly size: number;
  readonly weight: number;
}

interface Entry<V> {
  readonly result: LoadResult<V>;
  readonly expires: number;
  readonly weight: number;
}

export function createPageCache<V>(options: CacheOptions<V>): PageCache<V> {
  const entries = new Map<string, Entry<V>>();
  const inflight = new Map<string, Promise<LoadResult<V>>>();
  let weight = 0;

  const remove = (key: string) => {
    const e = entries.get(key);
    if (e === undefined) return;
    weight -= e.weight;
    entries.delete(key);
  };

  const store = (key: string, result: LoadResult<V>) => {
    const ttl = result.ok ? options.ttlMs : result.error.cacheable ? options.failureTtlMs : 0;
    if (!(ttl > 0)) return;
    const w = result.ok ? Math.max(1, options.weigh(result.value)) : 1;
    if (w > options.maxWeight) return;
    remove(key);
    entries.set(key, { result, expires: options.now() + ttl, weight: w });
    weight += w;
    while (entries.size > options.maxEntries || weight > options.maxWeight) {
      const oldest = entries.keys().next();
      if (oldest.done) break;
      remove(oldest.value);
    }
  };

  return {
    get(key, load) {
      const hit = entries.get(key);
      if (hit !== undefined) {
        if (hit.expires > options.now()) {
          entries.delete(key); // move to the most recently used end
          entries.set(key, hit);
          return Promise.resolve(hit.result);
        }
        remove(key);
      }
      const pending = inflight.get(key);
      if (pending !== undefined) return pending;

      const started = Promise.resolve()
        .then(load)
        .then(
          (value): LoadResult<V> => ({ ok: true, value }),
          (error: unknown): LoadResult<V> => ({
            ok: false,
            error:
              error instanceof GatewayError
                ? error
                : new GatewayError('internal', 'The gateway could not load this page.'),
          }),
        )
        .then((result) => {
          inflight.delete(key);
          store(key, result);
          return result;
        });
      inflight.set(key, started);
      return started;
    },
    get size() {
      return entries.size;
    },
    get weight() {
      return weight;
    },
  };
}
