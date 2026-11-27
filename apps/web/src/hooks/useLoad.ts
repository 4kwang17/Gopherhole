/**
 * Loads a value for a key, with a small in-memory cache so back and forward are
 * instant. A cached key renders ready on the first render; a new key renders
 * `loading` until its request settles. Requests for a key the view has left are
 * aborted.
 */
import { useEffect, useRef, useState } from 'react';
import { ApiFailure, isAbort } from '../api/client';

export type Load<T> =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly data: T }
  | { readonly state: 'failed'; readonly message: string };

const LOADING = { state: 'loading' } as const;

export class LoadCache<T> {
  readonly #entries = new Map<string, T>();
  readonly #limit: number;
  constructor(limit = 100) {
    this.#limit = limit;
  }
  get(key: string): T | undefined {
    return this.#entries.get(key);
  }
  has(key: string): boolean {
    return this.#entries.has(key);
  }
  set(key: string, value: T): void {
    this.#entries.delete(key);
    this.#entries.set(key, value);
    while (this.#entries.size > this.#limit) {
      const oldest = this.#entries.keys().next();
      if (oldest.done === true) break;
      this.#entries.delete(oldest.value);
    }
  }
  delete(key: string): void {
    this.#entries.delete(key);
  }
}

export function failureText(error: unknown): string {
  if (error instanceof ApiFailure) return error.message;
  if (error instanceof Error && error.message !== '') return error.message;
  return 'Something went wrong while talking to the gateway.';
}

/**
 * @param key  null loads nothing and returns null.
 * @param keep whether a loaded value may be cached (failures are never cached).
 * @param attempt change it to retry a failed key.
 */
export function useLoad<T>(
  cache: LoadCache<T>,
  key: string | null,
  fetcher: (signal: AbortSignal) => Promise<T>,
  options: { keep?: (value: T) => boolean; attempt?: number } = {},
): Load<T> | null {
  const [result, setResult] = useState<{ key: string; attempt: number; load: Load<T> } | null>(null);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const keepRef = useRef(options.keep);
  keepRef.current = options.keep;
  const attempt = options.attempt ?? 0;

  const cached = key !== null && cache.has(key);

  useEffect(() => {
    if (key === null || cache.has(key)) return;
    const controller = new AbortController();
    fetcherRef.current(controller.signal).then(
      (data) => {
        if (controller.signal.aborted) return;
        if (keepRef.current?.(data) ?? true) cache.set(key, data);
        setResult({ key, attempt, load: { state: 'ready', data } });
      },
      (error: unknown) => {
        if (controller.signal.aborted || isAbort(error)) return;
        setResult({ key, attempt, load: { state: 'failed', message: failureText(error) } });
      },
    );
    return () => controller.abort();
  }, [cache, key, attempt]);

  if (key === null) return null;
  if (cached) return { state: 'ready', data: cache.get(key) as T };
  if (result !== null && result.key === key && result.attempt === attempt) return result.load;
  return LOADING;
}
