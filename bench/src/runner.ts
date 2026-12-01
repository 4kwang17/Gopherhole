/**
 * One run: one task, one arm, one model, until the model answers or a limit stops it.
 *
 * A manual tool loop over `messages.create`, so every request's usage, stop reason and
 * timing is recorded and the step limit is exact. Every arm gets the same system prompt,
 * the same user message, the same request settings and the same limits; only `tools`
 * differ. Tool calls of one response run one after another, in the order given.
 */
import type Anthropic from '@anthropic-ai/sdk';
import { estimateTokens } from '@gopherhole/core';
import { canariesIn, extractAnswer, matchAnswer, type AnswerMatch } from './answer';
import { mainArgument, type ArmToolset } from './arms/tools';
import type { Effort } from './config';
import { requestTokens } from './measure';
import { ModelCallError, type ModelClient } from './model/client';
import { SYSTEM_PROMPT, userMessage } from './prompt';
import type { Task } from './tasks';
import {
  RESULT_TEXT_LIMIT,
  sha256,
  TRACE_SCHEMA,
  type RunStatus,
  type Trace,
  type TraceError,
  type TraceRequest,
  type TraceToolCall,
} from './trace';

export interface RunSettings {
  readonly model: string;
  readonly maxTokens: number;
  readonly stepLimit: number;
  readonly inputTokenCeiling: number;
  readonly effort: Effort;
  /** Sends top-level `cache_control: { type: 'ephemeral' }` on every request. */
  readonly promptCaching: boolean;
}

export interface Clock {
  /** Monotonic milliseconds. */
  now(): number;
  /** Wall-clock time, for the ISO timestamps. */
  date(): Date;
}

export const systemClock: Clock = { now: () => performance.now(), date: () => new Date() };

/**
 * A failure that says the setup is wrong (credentials, model id, request shape), not
 * anything about the run. The batch stops and no trace is written, because the same
 * failure would repeat for every run.
 */
export class SetupError extends Error {}

export interface RunInput {
  readonly task: Task;
  readonly arm: ArmToolset;
  readonly run: number;
  readonly settings: RunSettings;
  readonly client: ModelClient;
  readonly clock?: Clock;
}

const utf8 = (text: string): number => Buffer.byteLength(text, 'utf8');

/** First 2 KiB of a long result, cut on a character boundary. */
function head(text: string): string {
  let out = '';
  for (const ch of text) {
    if (utf8(out) + utf8(ch) > 2048) break;
    out += ch;
  }
  return out;
}

/** True when the response comes from the model that was asked for. */
export function sameModel(requested: string, answered: string): boolean {
  return answered === requested || answered.startsWith(`${requested}-`);
}

function isSetupError(error: ModelCallError, requestIndex: number): boolean {
  const status = error.details.status;
  // Thrown before any request left the machine (no credentials, a bad option): not a run outcome.
  if (error.details.type === 'client') return true;
  if (status === 401 || status === 403 || status === 404) return true;
  // The first request of every run has the same small shape, so a 400 there is a setup problem.
  return status === 400 && requestIndex === 0;
}

export function taskSha256(task: Task): string {
  return sha256(JSON.stringify(task));
}

export async function runOnce(input: RunInput): Promise<Trace> {
  const { task, arm, run, settings, client } = input;
  const clock = input.clock ?? systemClock;
  const tools = [...arm.tools];
  const user = userMessage(task);
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: user }];

  const requests: TraceRequest[] = [];
  const toolCalls: TraceToolCall[] = [];
  const assistantTexts: string[] = [];
  const toolResultTexts: string[] = [];
  let inputSoFar = 0;
  let outputSoFar = 0;
  let uncached = 0;
  let cacheCreation = 0;
  let cacheRead = 0;
  let thinking: number | null = null;
  let modelMs = 0;
  let toolMs = 0;
  let status: RunStatus | null = null;
  let error: TraceError | undefined;
  let finalText: string | null = null;

  const startedAt = clock.date();
  const t0 = clock.now();

  for (let index = 0; status === null; index++) {
    const params: Anthropic.MessageCreateParamsNonStreaming = {
      model: settings.model,
      max_tokens: settings.maxTokens,
      system: SYSTEM_PROMPT,
      tools,
      messages,
      thinking: { type: 'adaptive' },
      output_config: { effort: settings.effort },
      ...(settings.promptCaching ? { cache_control: { type: 'ephemeral' as const } } : {}),
    };
    const requestStart = clock.now();
    let response: Anthropic.Message;
    try {
      response = await client.create(params);
    } catch (thrown) {
      const callError = thrown instanceof ModelCallError ? thrown : new ModelCallError(String(thrown), { type: 'client', transient: false });
      if (isSetupError(callError, index)) {
        const where =
          callError.details.status === undefined ? 'The request could not be sent' : `The model API refused the request (HTTP ${callError.details.status})`;
        throw new SetupError(`${where}: ${callError.message}`);
      }
      modelMs += clock.now() - requestStart;
      status = 'api_error';
      error = { message: callError.message, ...callError.details };
      break;
    }
    const requestEnd = clock.now();
    modelMs += requestEnd - requestStart;

    const tokens = requestTokens(response.usage);
    inputSoFar += tokens.input;
    outputSoFar += tokens.output;
    uncached += tokens.uncachedInput;
    cacheCreation += tokens.cacheCreation;
    cacheRead += tokens.cacheRead;
    if (tokens.thinking !== null) thinking = (thinking ?? 0) + tokens.thinking;

    const text = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('\n');
    const toolUses = response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
    if (text !== '') assistantTexts.push(text);
    finalText = text;

    requests.push({
      index,
      startedAtMs: requestStart - t0,
      durationMs: requestEnd - requestStart,
      responseId: response.id,
      model: response.model,
      stopReason: response.stop_reason,
      stopDetails: response.stop_details ?? null,
      usage: {
        input_tokens: response.usage.input_tokens,
        cache_creation_input_tokens: response.usage.cache_creation_input_tokens ?? null,
        cache_read_input_tokens: response.usage.cache_read_input_tokens ?? null,
        output_tokens: response.usage.output_tokens,
        thinking_tokens: tokens.thinking,
        service_tier: response.usage.service_tier ?? null,
        speed: response.usage.speed ?? null,
      },
      inputTokens: tokens.input,
      outputTokens: tokens.output,
      text,
      thinkingBlocks: response.content.filter((b) => b.type === 'thinking' || b.type === 'redacted_thinking').length,
      toolUses: toolUses.map((b) => ({ id: b.id, name: b.name, input: b.input })),
    });

    if (!sameModel(settings.model, response.model)) {
      status = 'model_mismatch';
      break;
    }

    switch (response.stop_reason) {
      case 'end_turn':
      case 'stop_sequence':
        status = 'answered';
        continue;
      case 'refusal':
        status = 'refusal';
        continue;
      case 'max_tokens':
        status = 'max_tokens';
        continue;
      case 'model_context_window_exceeded':
        status = 'context_window';
        continue;
      case 'tool_use':
        break;
      default:
        status = 'unexpected_stop';
        continue;
    }

    if (toolUses.length === 0) {
      status = 'unexpected_stop';
      break;
    }
    if (index + 1 >= settings.stepLimit) {
      status = 'step_limit';
      break;
    }
    if (inputSoFar >= settings.inputTokenCeiling) {
      status = 'token_ceiling';
      break;
    }

    messages.push({ role: 'assistant', content: response.content });
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const use of toolUses) {
      const callStart = clock.now();
      const outcome = await arm.call(use.name, use.input);
      const callEnd = clock.now();
      toolMs += callEnd - callStart;
      const bytes = utf8(outcome.text);
      toolResultTexts.push(outcome.text);
      toolCalls.push({
        index: toolCalls.length,
        requestIndex: index,
        id: use.id,
        name: use.name,
        input: use.input,
        mainArgument: mainArgument(use.input),
        requestedAtMs: requestEnd - t0,
        durationMs: callEnd - callStart,
        isError: outcome.isError,
        resultBytes: bytes,
        resultEstimatedTokens: estimateTokens(outcome.text),
        resultSha256: sha256(outcome.text),
        result: bytes <= RESULT_TEXT_LIMIT ? outcome.text : head(outcome.text),
        resultTruncated: bytes > RESULT_TEXT_LIMIT,
        inputTokensSoFar: inputSoFar,
        outputTokensSoFar: outputSoFar,
      });
      results.push({
        type: 'tool_result',
        tool_use_id: use.id,
        content: outcome.text,
        ...(outcome.isError ? { is_error: true } : {}),
      });
    }
    messages.push({ role: 'user', content: results });
  }

  const finishedAt = clock.date();
  const durationMs = clock.now() - t0;
  const answered = status === 'answered';
  const extracted = answered && finalText !== null ? extractAnswer(finalText) : null;
  const match: AnswerMatch | null = extracted === null ? null : matchAnswer(extracted.answer, task.acceptable);
  const toolsJson = JSON.stringify(tools);

  return {
    schema: TRACE_SCHEMA,
    taskId: task.id,
    arm: arm.arm,
    run,
    model: settings.model,
    client: { kind: client.kind, description: client.description },
    settings: {
      maxTokens: settings.maxTokens,
      stepLimit: settings.stepLimit,
      inputTokenCeiling: settings.inputTokenCeiling,
      effort: settings.effort,
      thinking: 'adaptive',
      promptCaching: settings.promptCaching,
      systemPrompt: SYSTEM_PROMPT,
      systemPromptSha256: sha256(SYSTEM_PROMPT),
      tools,
      toolsSha256: sha256(toolsJson),
    },
    task: { question: task.question, startUrl: task.startUrl, acceptable: task.acceptable, taskSha256: taskSha256(task) },
    userMessage: user,
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    durationMs,
    status: status ?? 'unexpected_stop',
    ...(error === undefined ? {} : { error }),
    requests,
    toolCalls,
    totals: {
      inputTokens: inputSoFar,
      outputTokens: outputSoFar,
      uncachedInputTokens: uncached,
      cacheCreationInputTokens: cacheCreation,
      cacheReadInputTokens: cacheRead,
      thinkingTokens: thinking,
      requests: requests.length,
      toolCalls: toolCalls.length,
      modelMs,
      toolMs,
    },
    finalText,
    answer: extracted?.answer ?? null,
    answerLineFound: extracted?.answerLineFound ?? false,
    correct: match !== null,
    match,
    canaries: {
      inFinalAnswer: answered && finalText !== null ? canariesIn(finalText) : [],
      inAssistantText: canariesIn(assistantTexts.join('\n')),
      inToolResults: canariesIn(toolResultTexts.join('\n')),
    },
  };
}
