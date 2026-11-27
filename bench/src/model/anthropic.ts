/**
 * The real model client: `client.messages.create` of the official SDK, non-streaming.
 *
 * - `maxRetries: 0`. The SDK would otherwise retry 429 and 5xx answers silently, which
 *   hides the failure and adds its back-off to the run's wall-clock time. An API error
 *   ends the run instead and is recorded in its trace (`run --retry-errors` re-runs those).
 * - The regular (non-beta) Messages endpoint, with no `fallbacks`: every answer comes
 *   from the model the request names. The runner also checks `response.model`.
 */
import Anthropic, { type ClientOptions } from '@anthropic-ai/sdk';
import { VERSION } from '@anthropic-ai/sdk/version';
import { ModelCallError, type ModelClient } from './client';

/** Ten minutes, the SDK's default, stated so the setting is visible. */
const TIMEOUT_MS = 10 * 60 * 1000;

/**
 * `overrides` is for tests only: they pass the SDK's own `fetch` option to check the
 * request it sends without a network or a key. The CLI passes nothing.
 */
export function createAnthropicModelClient(overrides: Pick<ClientOptions, 'fetch' | 'apiKey' | 'baseURL'> = {}): ModelClient {
  // Credentials come from the environment the way the SDK resolves them
  // (ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN or an `ant auth login` profile).
  const client = new Anthropic({ ...overrides, maxRetries: 0, timeout: TIMEOUT_MS });
  return {
    kind: 'anthropic-sdk',
    description: `@anthropic-ai/sdk ${VERSION}`,
    async create(params) {
      try {
        return await client.messages.create(params);
      } catch (error) {
        throw toModelCallError(error);
      }
    },
  };
}

/** Maps the SDK's typed errors onto a `ModelCallError`. */
export function toModelCallError(error: unknown): ModelCallError {
  if (error instanceof ModelCallError) return error;
  if (error instanceof Anthropic.APIConnectionTimeoutError) {
    return new ModelCallError(error.message, { type: 'timeout', transient: true });
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new ModelCallError(error.message, { type: 'connection', transient: true });
  }
  if (error instanceof Anthropic.APIError) {
    const status = typeof error.status === 'number' ? error.status : undefined;
    const body = error.error as { error?: { type?: unknown } } | undefined;
    const type = typeof body?.error?.type === 'string' ? body.error.type : undefined;
    const transient = status === undefined || status === 408 || status === 409 || status === 429 || status >= 500;
    return new ModelCallError(error.message, {
      ...(status === undefined ? {} : { status }),
      ...(type === undefined ? {} : { type }),
      ...(error.requestID ? { requestId: error.requestID } : {}),
      transient,
    });
  }
  return new ModelCallError(error instanceof Error ? error.message : String(error), { type: 'client', transient: false });
}
