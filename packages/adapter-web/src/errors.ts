/**
 * Failures the gateway reports to a client. The message is the whole report: short,
 * readable, and free of stack traces, error codes from libraries or internal detail.
 */
import { LIMITS } from '@gopherhole/core';

export type ErrorCode =
  | 'bad-selector'
  | 'not-served'
  | 'expired'
  | 'external'
  | 'budget'
  | 'search-too-long'
  | 'no-node'
  | 'render'
  | 'robots-denied'
  | 'robots-unreachable'
  | 'dns'
  | 'private-address'
  | 'connect'
  | 'timeout'
  | 'too-large'
  | 'too-many-redirects'
  | 'bad-redirect'
  | 'status'
  | 'content-type'
  | 'encoding'
  | 'busy'
  | 'internal';

export class GatewayError extends Error {
  readonly code: ErrorCode;
  /** False for failures that say nothing about the page itself, such as a full queue. */
  readonly cacheable: boolean;

  constructor(code: ErrorCode, message: string, options: { cacheable?: boolean } = {}) {
    super(message);
    this.name = 'GatewayError';
    this.code = code;
    this.cacheable = options.cacheable ?? true;
  }
}

export function isGatewayError(value: unknown): value is GatewayError {
  return value instanceof GatewayError;
}

const CONTROL = /[\u0000-\u001F\u007F-\u009F]/g;

/** Removes control characters (TAB, CR, LF and NUL among them). */
export function stripControls(text: string): string {
  return text.replace(CONTROL, '');
}

/** Fits a display string under `LIMITS.displayCodePoints`, ending with an ellipsis when cut. */
export function clampText(text: string): string {
  const points = Array.from(stripControls(text));
  if (points.length < LIMITS.displayCodePoints) return points.join('');
  return `${points.slice(0, LIMITS.displayCodePoints - 2).join('')}…`;
}

/** A hostname taken from a request or an upstream answer, made safe to show. */
export function showHost(host: string): string {
  const cleaned = stripControls(host).replace(/[^A-Za-z0-9.:\-[\]]/g, '');
  const points = Array.from(cleaned);
  return points.length > 40 ? `${points.slice(0, 39).join('')}…` : cleaned || 'this site';
}
