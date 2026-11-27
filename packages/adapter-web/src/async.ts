/**
 * Small async helpers: a deadline driven by an injected timer, a race against an abort
 * signal, and a per-host concurrency limit.
 */
import { GatewayError } from './errors';

/** Schedules `fn` after `ms` milliseconds and returns a function that cancels it. */
export type SetTimer = (ms: number, fn: () => void) => () => void;

export const realSetTimer: SetTimer = (ms, fn) => {
  const handle = setTimeout(fn, ms);
  handle.unref?.();
  return () => clearTimeout(handle);
};

export interface Deadline {
  readonly signal: AbortSignal;
  cancel(): void;
}

/** An abort signal that fires with `reason` after `ms`. */
export function createDeadline(ms: number, setTimer: SetTimer, reason: () => Error): Deadline {
  const controller = new AbortController();
  const cancel = setTimer(ms, () => controller.abort(reason()));
  return { signal: controller.signal, cancel };
}

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new GatewayError('timeout', 'The request was cancelled.');
}

/**
 * Settles with `promise`, or rejects with the signal's reason as soon as it aborts.
 * `onLate` receives a value that arrives after the race was lost, so it can be released.
 */
export function raceSignal<T>(promise: Promise<T>, signal: AbortSignal, onLate?: (value: T) => void): Promise<T> {
  if (signal.aborted) {
    promise.then((v) => onLate?.(v), () => {});
    return Promise.reject(abortReason(signal));
  }
  return new Promise<T>((resolve, reject) => {
    let done = false;
    const onAbort = () => {
      if (done) return;
      done = true;
      reject(abortReason(signal));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        if (done) {
          onLate?.(value);
          return;
        }
        done = true;
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        if (done) return;
        done = true;
        reject(error);
      },
    );
  });
}

export interface HostLimiter {
  /** Runs `task` once fewer than the limit are running for `host`. */
  run<T>(host: string, signal: AbortSignal, task: () => Promise<T>): Promise<T>;
  /** Tasks running for a host; for tests. */
  active(host: string): number;
}

/**
 * At most `perHost` tasks run at once for one host; up to `maxQueue` more wait in line.
 * Beyond that the request fails at once instead of piling up.
 */
export function createHostLimiter(perHost: number, maxQueue: number): HostLimiter {
  const running = new Map<string, number>();
  const queues = new Map<string, (() => void)[]>();

  const release = (host: string) => {
    const queue = queues.get(host);
    const next = queue?.shift();
    if (queue && queue.length === 0) queues.delete(host);
    if (next) {
      next(); // hands the slot straight to the next task
      return;
    }
    const count = (running.get(host) ?? 1) - 1;
    if (count <= 0) running.delete(host);
    else running.set(host, count);
  };

  const acquire = (host: string, signal: AbortSignal): Promise<void> => {
    const count = running.get(host) ?? 0;
    if (count < perHost) {
      running.set(host, count + 1);
      return Promise.resolve();
    }
    const queue = queues.get(host) ?? [];
    if (queue.length >= maxQueue) {
      return Promise.reject(
        new GatewayError('busy', 'The gateway is busy with this site. Try again shortly.', { cacheable: false }),
      );
    }
    queues.set(host, queue);
    return new Promise<void>((resolve, reject) => {
      const grant = () => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      };
      const onAbort = () => {
        const q = queues.get(host);
        const i = q?.indexOf(grant) ?? -1;
        if (q && i >= 0) q.splice(i, 1);
        if (q && q.length === 0) queues.delete(host);
        reject(abortReason(signal));
      };
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
      queue.push(grant);
    });
  };

  return {
    async run(host, signal, task) {
      await acquire(host, signal);
      try {
        return await task();
      } finally {
        release(host);
      }
    },
    active(host) {
      return running.get(host) ?? 0;
    },
  };
}
