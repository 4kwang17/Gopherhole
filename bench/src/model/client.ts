/**
 * The seam between the runner and a model. The runner speaks the SDK's own request and
 * response types, so the real client is a thin wrapper and the scripted fake used in
 * tests produces exactly what the real one would hand back.
 */
import type Anthropic from '@anthropic-ai/sdk';

export type ModelClientKind = 'anthropic-sdk' | 'scripted-fake';

export interface ModelClient {
  /** Recorded in every trace. The report refuses to write `scripted-fake` runs into bench/results. */
  readonly kind: ModelClientKind;
  /** For example `@anthropic-ai/sdk 1.14.0`. */
  readonly description: string;
  /** One Messages API request. Rejects with a `ModelCallError` on any API or connection failure. */
  create(params: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message>;
}

export interface ModelCallErrorDetails {
  /** HTTP status, when the API answered. */
  readonly status?: number;
  /** The API's error type (`rate_limit_error`, `overloaded_error`, ...), or `connection` / `timeout`. */
  readonly type?: string;
  readonly requestId?: string;
  /** Rate limits, overload, server errors, timeouts and dropped connections. */
  readonly transient: boolean;
}

export class ModelCallError extends Error {
  readonly details: ModelCallErrorDetails;
  constructor(message: string, details: ModelCallErrorDetails) {
    super(message);
    this.name = 'ModelCallError';
    this.details = details;
  }
}
