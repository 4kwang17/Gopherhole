/**
 * The client's view of the HTTP API (routes in .kiro/steering/api.md, shapes in
 * packages/server/src/api-types.ts). Types only are imported from the server.
 */
import type {
  InfoView,
  InspectView,
  ReplayData,
  ResolveView,
} from '@gopherhole/server/api-types';

export interface Api {
  info(signal?: AbortSignal): Promise<InfoView>;
  resolve(selector: string, search: string | undefined, signal?: AbortSignal): Promise<ResolveView>;
  /** `null` when the selector is not a page (status 404). */
  inspect(selector: string, signal?: AbortSignal): Promise<InspectView | null>;
  /** `null` when no runs are recorded (status 404). */
  replay(signal?: AbortSignal): Promise<ReplayData | null>;
  /**
   * Set only by the development mock. The interface shows it so canned data can
   * never pass for a real response.
   */
  readonly mock?: {
    readonly label: string;
    /** True when `replay()` returns invented sample runs. */
    readonly sampleReplay: boolean;
  };
}

export class ApiFailure extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiFailure';
    this.status = status;
  }
}

type FetchLike = (input: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<Response>;

export function createHttpApi(base = '', fetchImpl: FetchLike = (input, init) => fetch(input, init)): Api {
  async function get(path: string, params: Record<string, string | undefined>, signal?: AbortSignal) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value !== undefined) query.set(key, value);
    const qs = query.toString();
    const url = `${base}${path}${qs === '' ? '' : `?${qs}`}`;
    let response: Response;
    try {
      response = await fetchImpl(url, { signal, headers: { accept: 'application/json' } });
    } catch (error) {
      if (isAbort(error)) throw error;
      throw new ApiFailure(0, 'The gateway did not answer. Check that the server is running.');
    }
    return response;
  }

  async function json<T>(response: Response, check: (value: unknown) => value is T, what: string): Promise<T> {
    let body: unknown;
    let parsed = true;
    try {
      body = await response.json();
    } catch {
      parsed = false;
    }
    if (!response.ok) throw new ApiFailure(response.status, errorText(parsed ? body : null, response.status));
    if (!parsed) throw new ApiFailure(response.status, `The gateway sent ${what} that is not valid JSON.`);
    if (!check(body)) throw new ApiFailure(response.status, `The gateway sent ${what} in an unexpected shape.`);
    return body;
  }

  return {
    async info(signal) {
      return json(await get('/api/info', {}, signal), isInfoView, 'server info');
    },
    async resolve(selector, search, signal) {
      return json(await get('/api/resolve', { selector, search }, signal), isResolveView, 'a response');
    },
    async inspect(selector, signal) {
      const response = await get('/api/inspect', { selector }, signal);
      if (response.status === 404) return null;
      return json(response, isInspectView, 'page statistics');
    },
    async replay(signal) {
      const response = await get('/api/replay', {}, signal);
      if (response.status === 404) return null;
      return json(response, isReplayData, 'the replay file');
    },
  };
}

export function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

function errorText(body: unknown, status: number): string {
  // The body of a failed request is an `ApiError`: { error: string }.
  const error = isRecord(body) ? body.error : undefined;
  if (typeof error === 'string' && error !== '') return error;
  if (status === 502 || status === 503 || status === 504) {
    return `The gateway did not answer (status ${String(status)}). Check that the server is running.`;
  }
  return `The gateway answered with status ${String(status)}.`;
}

// ---------------------------------------------------------------------------
// Shape checks: enough to fail with a clear message instead of a crash.
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isSize(value: unknown): boolean {
  return isRecord(value) && isNumber(value.bytes) && isNumber(value.tokens);
}

export function isInfoView(value: unknown): value is InfoView {
  return (
    isRecord(value) &&
    typeof value.gopherHost === 'string' &&
    isNumber(value.gopherPort) &&
    Array.isArray(value.sites)
  );
}

export function isResolveView(value: unknown): value is ResolveView {
  if (!isRecord(value) || typeof value.selector !== 'string' || typeof value.wire !== 'string') return false;
  if (value.kind === 'menu') {
    return (
      Array.isArray(value.items) &&
      value.items.every(
        (item: unknown) =>
          isRecord(item) &&
          typeof item.type === 'string' &&
          typeof item.display === 'string' &&
          typeof item.selector === 'string',
      )
    );
  }
  return value.kind === 'text' && Array.isArray(value.lines) && value.lines.every((l) => typeof l === 'string');
}

export function isInspectView(value: unknown): value is InspectView {
  return (
    isRecord(value) &&
    typeof value.url === 'string' &&
    isSize(value.raw) &&
    isSize(value.menu) &&
    isRecord(value.parts) &&
    isNumber(value.parts.code) &&
    isNumber(value.parts.boilerplate) &&
    isNumber(value.parts.content)
  );
}

export function isReplayData(value: unknown): value is ReplayData {
  if (!isRecord(value) || typeof value.model !== 'string' || !Array.isArray(value.tasks)) return false;
  return value.tasks.every(
    (task: unknown) =>
      isRecord(task) &&
      typeof task.id === 'string' &&
      isRecord(task.arms) &&
      ['html', 'markdown', 'gopherhole'].every((arm) => {
        const a = (task.arms as Record<string, unknown>)[arm];
        return isRecord(a) && isRecord(a.representative) && Array.isArray(a.representative.steps);
      }),
  );
}
