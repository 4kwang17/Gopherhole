/**
 * Per-client rate limiting: one token bucket per client address. A bucket holds up to
 * `perMinute` tokens and refills continuously at `perMinute` tokens a minute, so a client
 * may burst up to a minute's allowance and then sustain the configured rate.
 */
export interface RateLimiter {
  /** Takes one token for `key`. Returns 0 when allowed, else the seconds to wait. */
  take(key: string): number;
}

export interface RateLimiterOptions {
  /** Requests per minute. 0 turns the limit off. */
  readonly perMinute: number;
  /** Milliseconds. Default `Date.now`. */
  readonly now?: () => number;
  /** Buckets kept. Beyond it, the least recently used buckets are dropped. Default 10 000. */
  readonly maxKeys?: number;
}

interface Bucket {
  tokens: number;
  at: number;
}

export function createRateLimiter(options: RateLimiterOptions): RateLimiter {
  const { perMinute } = options;
  const now = options.now ?? Date.now;
  const maxKeys = options.maxKeys ?? 10_000;
  if (!(perMinute > 0)) return { take: () => 0 };
  const perMs = perMinute / 60_000;
  // Map iteration order is insertion order; re-inserting on use keeps it least-recently-used first.
  const buckets = new Map<string, Bucket>();

  return {
    take(key) {
      const t = now();
      const bucket = buckets.get(key) ?? { tokens: perMinute, at: t };
      buckets.delete(key);
      bucket.tokens = Math.min(perMinute, bucket.tokens + Math.max(0, t - bucket.at) * perMs);
      bucket.at = t;
      let wait = 0;
      if (bucket.tokens >= 1) bucket.tokens -= 1;
      else wait = Math.max(1, Math.ceil((1 - bucket.tokens) / perMs / 1000));
      buckets.set(key, bucket);
      while (buckets.size > maxKeys) {
        const oldest = buckets.keys().next().value;
        if (oldest === undefined) break;
        buckets.delete(oldest);
      }
      return wait;
    },
  };
}
