/**
 * DEVELOPMENT ONLY. An `Api` that answers from canned data instead of the server.
 * Loaded by main.tsx only when `import.meta.env.DEV` is true and the mode is
 * "mock", so production builds do not contain it.
 */
import type { Api } from '../api/client';
import { MOCK_INFO, mockInspect, mockResolve } from './data';
import { SAMPLE_REPLAY } from './sample-replay';

export interface MockOptions {
  /** Simulated network delay. */
  readonly latencyMs?: number;
  /** Return the invented sample replay instead of "no runs recorded" (404). */
  readonly sampleReplay?: boolean;
}

function delay<T>(ms: number, value: () => T, signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      try {
        resolve(value());
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    }, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    });
  });
}

export function createMockApi(options: MockOptions = {}): Api {
  const latency = options.latencyMs ?? 160;
  const sampleReplay = options.sampleReplay ?? false;
  return {
    mock: {
      label: sampleReplay
        ? 'Mock API with sample replay data. Pages, figures and runs are invented for development.'
        : 'Mock API. Pages and figures are canned for development, not measurements.',
      sampleReplay,
    },
    info: (signal) => delay(latency / 2, () => MOCK_INFO, signal),
    resolve: (selector, search, signal) => delay(latency, () => mockResolve(selector, search), signal),
    inspect: (selector, signal) => delay(latency * 1.5, () => mockInspect(selector), signal),
    replay: (signal) => delay(latency, () => (sampleReplay ? SAMPLE_REPLAY : null), signal),
  };
}
