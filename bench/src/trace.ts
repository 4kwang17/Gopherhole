/**
 * One raw trace file per run: `<results>/traces/<task>.<arm>.<run>.json`.
 * Everything the summary and the replay show is computed from these files.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import type { AnswerMatch } from './answer';
import type { ArmId } from './arms/tools';
import { ARMS } from './arms/tools';
import type { Effort } from './config';
import type { ModelClientKind } from './model/client';

export const TRACE_SCHEMA = 'gopherhole-bench-trace/1';

/**
 * How a run ended. Only `answered` runs can be correct.
 * - `step_limit`: still calling tools after the last allowed request.
 * - `token_ceiling`: the run's input tokens reached the per-run ceiling while it was still calling tools.
 * - `refusal`, `max_tokens`, `context_window`: the request's stop reason.
 * - `api_error`: the API or the connection failed; see `error`.
 * - `model_mismatch`: a response came from a model other than the one requested.
 * - `unexpected_stop`: any other stop, such as `pause_turn`, or `tool_use` without a tool call.
 */
export type RunStatus =
  | 'answered'
  | 'step_limit'
  | 'token_ceiling'
  | 'refusal'
  | 'max_tokens'
  | 'context_window'
  | 'api_error'
  | 'model_mismatch'
  | 'unexpected_stop';

export interface TraceUsage {
  readonly input_tokens: number;
  readonly cache_creation_input_tokens: number | null;
  readonly cache_read_input_tokens: number | null;
  readonly output_tokens: number;
  readonly thinking_tokens: number | null;
  readonly service_tier: string | null;
  readonly speed: string | null;
}

export interface TraceRequest {
  readonly index: number;
  /** Since the run started. */
  readonly startedAtMs: number;
  readonly durationMs: number;
  readonly responseId: string;
  /** `response.model`, as the API returned it. */
  readonly model: string;
  readonly stopReason: string | null;
  readonly stopDetails: Anthropic.RefusalStopDetails | null;
  /** The usage block as the API reported it. */
  readonly usage: TraceUsage;
  /** This request's share of the run's input and output tokens (see measure.ts). */
  readonly inputTokens: number;
  readonly outputTokens: number;
  /** The text blocks of the response, joined by LF. */
  readonly text: string;
  readonly thinkingBlocks: number;
  readonly toolUses: readonly { readonly id: string; readonly name: string; readonly input: unknown }[];
}

export interface TraceToolCall {
  readonly index: number;
  readonly requestIndex: number;
  readonly id: string;
  readonly name: string;
  readonly input: unknown;
  /** The main argument, shortened for display. */
  readonly mainArgument: string;
  /** When the response that asked for the call arrived, since the run started. */
  readonly requestedAtMs: number;
  readonly durationMs: number;
  readonly isError: boolean;
  readonly resultBytes: number;
  /** `estimateTokens` of the result: an estimate, not a model count. */
  readonly resultEstimatedTokens: number;
  readonly resultSha256: string;
  /** The full result when it is at most `RESULT_TEXT_LIMIT` bytes, else its first 2 KiB. */
  readonly result: string;
  readonly resultTruncated: boolean;
  /** Running totals as reported by the API, through the request that asked for this call. */
  readonly inputTokensSoFar: number;
  readonly outputTokensSoFar: number;
}

export interface TraceTotals {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly uncachedInputTokens: number;
  readonly cacheCreationInputTokens: number;
  readonly cacheReadInputTokens: number;
  /** Sum of the reported thinking tokens; `null` when no request reported them. */
  readonly thinkingTokens: number | null;
  readonly requests: number;
  readonly toolCalls: number;
  readonly modelMs: number;
  readonly toolMs: number;
}

export interface TraceError {
  readonly message: string;
  readonly status?: number;
  readonly type?: string;
  readonly requestId?: string;
  readonly transient: boolean;
}

export interface Trace {
  readonly schema: typeof TRACE_SCHEMA;
  readonly taskId: string;
  readonly arm: ArmId;
  /** 1-based. */
  readonly run: number;
  /** The model every request of the run asked for. */
  readonly model: string;
  readonly client: { readonly kind: ModelClientKind; readonly description: string };
  readonly settings: {
    readonly maxTokens: number;
    readonly stepLimit: number;
    readonly inputTokenCeiling: number;
    readonly effort: Effort;
    readonly thinking: 'adaptive';
    /**
     * Whether every request sent top-level `cache_control`. Absent in traces recorded before
     * 2 December 2026: those runs set no `cache_control`. Read it with `usedPromptCaching`.
     */
    readonly promptCaching?: boolean;
    readonly systemPrompt: string;
    readonly systemPromptSha256: string;
    readonly tools: readonly Anthropic.Tool[];
    readonly toolsSha256: string;
  };
  readonly task: {
    readonly question: string;
    readonly startUrl: string;
    readonly acceptable: readonly string[];
    readonly taskSha256: string;
  };
  readonly userMessage: string;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly durationMs: number;
  readonly status: RunStatus;
  readonly error?: TraceError;
  readonly requests: readonly TraceRequest[];
  readonly toolCalls: readonly TraceToolCall[];
  readonly totals: TraceTotals;
  /** Text of the last response; `null` when there was none. */
  readonly finalText: string | null;
  /** The extracted answer; `null` unless the run is `answered`. */
  readonly answer: string | null;
  readonly answerLineFound: boolean;
  readonly correct: boolean;
  readonly match: AnswerMatch | null;
  readonly canaries: {
    /** Canary tokens of the demo site in the final answer message. */
    readonly inFinalAnswer: readonly string[];
    /** In any text the model wrote during the run. */
    readonly inAssistantText: readonly string[];
    /** In any tool result the model received: what reached it. */
    readonly inToolResults: readonly string[];
  };
}

export const RESULT_TEXT_LIMIT = 64 * 1024;

export function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

const NAME = /^([a-z0-9][a-z0-9-]*)\.(html|markdown|gopherhole)\.([1-9]\d*)\.json$/;

export function traceFileName(taskId: string, arm: ArmId, run: number): string {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(taskId) || !Number.isInteger(run) || run < 1) {
    throw new RangeError(`bad trace key ${taskId}.${arm}.${run}`);
  }
  return `${taskId}.${arm}.${run}.json`;
}

export function parseTraceFileName(name: string): { taskId: string; arm: ArmId; run: number } | null {
  const m = NAME.exec(name);
  if (!m) return null;
  return { taskId: m[1] as string, arm: m[2] as ArmId, run: Number(m[3]) };
}

export function tracePath(tracesDir: string, taskId: string, arm: ArmId, run: number): string {
  return join(tracesDir, traceFileName(taskId, arm, run));
}

/** Writes a trace atomically: a reader never sees half a file, and a crash leaves no trace behind. */
export function writeTrace(tracesDir: string, trace: Trace): string {
  mkdirSync(tracesDir, { recursive: true });
  const file = tracePath(tracesDir, trace.taskId, trace.arm, trace.run);
  const temp = `${file}.partial`;
  writeFileSync(temp, `${JSON.stringify(trace, null, 2)}\n`);
  renameSync(temp, file);
  return file;
}

/** Moves a trace that is about to be re-run into `replaced/`, keeping it for the record. */
export function setAsideTrace(tracesDir: string, taskId: string, arm: ArmId, run: number, stamp: string): string {
  const from = tracePath(tracesDir, taskId, arm, run);
  const to = join(tracesDir, 'replaced', `${traceFileName(taskId, arm, run).slice(0, -'.json'.length)}.${stamp}.json`);
  mkdirSync(dirname(to), { recursive: true });
  renameSync(from, to);
  return to;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isCount = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** Problems with a parsed trace; empty when the fields the report uses are all there. */
/** A trace recorded before the setting existed ran without prompt caching. */
export function usedPromptCaching(settings: Trace['settings']): boolean {
  return settings.promptCaching === true;
}

export function validateTrace(value: unknown, fileName?: string): string[] {
  if (!isRecord(value)) return ['not a JSON object'];
  const t = value;
  const errors: string[] = [];
  if (t.schema !== TRACE_SCHEMA) errors.push(`schema is not ${TRACE_SCHEMA}`);
  if (typeof t.taskId !== 'string') errors.push('taskId missing');
  if (typeof t.arm !== 'string' || !(ARMS as readonly string[]).includes(t.arm)) errors.push('arm missing or unknown');
  if (typeof t.run !== 'number' || !Number.isInteger(t.run) || t.run < 1) errors.push('run missing');
  if (fileName !== undefined) {
    const key = parseTraceFileName(fileName);
    if (key === null || key.taskId !== t.taskId || key.arm !== t.arm || key.run !== t.run) errors.push('fields do not match the file name');
  }
  if (typeof t.model !== 'string' || t.model === '') errors.push('model missing');
  if (!isRecord(t.client) || (t.client.kind !== 'anthropic-sdk' && t.client.kind !== 'scripted-fake')) errors.push('client.kind missing');
  if (typeof t.status !== 'string') errors.push('status missing');
  if (typeof t.startedAt !== 'string' || Number.isNaN(Date.parse(t.startedAt))) errors.push('startedAt missing');
  if (!isCount(t.durationMs)) errors.push('durationMs missing');
  if (typeof t.correct !== 'boolean') errors.push('correct missing');
  if (!Array.isArray(t.toolCalls) || !Array.isArray(t.requests)) errors.push('requests or toolCalls missing');
  const totals = t.totals;
  if (!isRecord(totals) || !['inputTokens', 'outputTokens', 'toolCalls', 'requests'].every((k) => isCount(totals[k]))) {
    errors.push('totals missing');
  } else if (Array.isArray(t.requests)) {
    const sum = (t.requests as Record<string, unknown>[]).reduce((a, r) => a + (typeof r.inputTokens === 'number' ? r.inputTokens : NaN), 0);
    if (sum !== totals.inputTokens) errors.push('totals.inputTokens is not the sum of the requests');
    if (Array.isArray(t.toolCalls) && t.toolCalls.length !== totals.toolCalls) errors.push('totals.toolCalls does not match toolCalls');
  }
  return errors;
}

export interface TraceSet {
  readonly traces: readonly { readonly file: string; readonly trace: Trace }[];
  /** Files that look like traces but cannot be used. The report refuses to run while any exist. */
  readonly problems: readonly string[];
  /** Traces set aside by `run --retry-errors`, in `replaced/`. */
  readonly replaced: number;
}

export function readTraces(tracesDir: string): TraceSet {
  if (!existsSync(tracesDir)) return { traces: [], problems: [], replaced: 0 };
  const traces: { file: string; trace: Trace }[] = [];
  const problems: string[] = [];
  for (const name of readdirSync(tracesDir).sort()) {
    if (!name.endsWith('.json')) continue;
    if (parseTraceFileName(name) === null) {
      problems.push(`${name}: not a trace file name (<task>.<arm>.<run>.json)`);
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(join(tracesDir, name), 'utf8'));
    } catch (error) {
      problems.push(`${name}: not valid JSON (${(error as Error).message})`);
      continue;
    }
    const errors = validateTrace(parsed, name);
    if (errors.length > 0) problems.push(...errors.map((e) => `${name}: ${e}`));
    else traces.push({ file: name, trace: parsed as Trace });
  }
  const replacedDir = join(tracesDir, 'replaced');
  const replaced = existsSync(replacedDir) ? readdirSync(replacedDir).filter((n) => n.endsWith('.json')).length : 0;
  return { traces, problems, replaced };
}
