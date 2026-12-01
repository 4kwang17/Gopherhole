/**
 * TESTS ONLY. Builds synthetic traces with invented numbers, marked as coming from the
 * scripted fake client. Never written outside a temporary directory.
 */
import type { ArmId, ArmToolset } from '../arms/tools';
import { RUN_DEFAULTS } from '../config';
import { SYSTEM_PROMPT, userMessage } from '../prompt';
import { taskSha256, type RunSettings } from '../runner';
import { toolsSha256 } from '../run';
import type { Task } from '../tasks';
import { sha256, TRACE_SCHEMA, type RunStatus, type Trace, type TraceRequest, type TraceToolCall } from '../trace';

export const TEST_SETTINGS: RunSettings = {
  model: 'test-model',
  maxTokens: RUN_DEFAULTS.maxTokens,
  stepLimit: RUN_DEFAULTS.stepLimit,
  inputTokenCeiling: RUN_DEFAULTS.inputTokenCeiling,
  effort: RUN_DEFAULTS.effort,
  promptCaching: false,
};

export interface FakeTraceSpec {
  readonly task: Task;
  readonly arm: ArmId;
  readonly run: number;
  readonly tools: ArmToolset;
  /** Input tokens of each request; one tool call between consecutive requests. */
  readonly inputs?: readonly number[];
  readonly output?: number;
  readonly durationMs?: number;
  readonly status?: RunStatus;
  readonly correct?: boolean;
  readonly canaries?: readonly string[];
  readonly settings?: RunSettings;
  readonly transient?: boolean;
  readonly startedAt?: string;
}

export function fakeTrace(spec: FakeTraceSpec): Trace {
  const settings = spec.settings ?? TEST_SETTINGS;
  const inputs = spec.inputs ?? [100, 200];
  const output = spec.output ?? 50;
  const status = spec.status ?? 'answered';
  const correct = spec.correct ?? status === 'answered';
  let inSoFar = 0;
  let outSoFar = 0;
  const requests: TraceRequest[] = inputs.map((input, index) => ({
    index,
    startedAtMs: index * 1000,
    durationMs: 900,
    responseId: `msg_${index}`,
    model: settings.model,
    stopReason: index === inputs.length - 1 ? 'end_turn' : 'tool_use',
    stopDetails: null,
    usage: {
      input_tokens: input,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
      output_tokens: output,
      thinking_tokens: 0,
      service_tier: 'standard',
      speed: 'standard',
    },
    inputTokens: input,
    outputTokens: output,
    text: '',
    thinkingBlocks: 1,
    toolUses: [],
  }));
  const toolCalls: TraceToolCall[] = inputs.slice(0, -1).map((input, index) => {
    inSoFar += input;
    outSoFar += output;
    const name = spec.tools.tools[0]?.name ?? 'tool';
    return {
      index,
      requestIndex: index,
      id: `toolu_${index}`,
      name,
      input: { url: spec.task.startUrl },
      mainArgument: spec.task.startUrl,
      requestedAtMs: index * 1000 + 900,
      durationMs: 5,
      isError: false,
      resultBytes: 10,
      resultEstimatedTokens: 3,
      resultSha256: sha256('0123456789'),
      result: '0123456789',
      resultTruncated: false,
      inputTokensSoFar: inSoFar,
      outputTokensSoFar: outSoFar,
    };
  });
  const startedAt = spec.startedAt ?? '2026-11-28T00:00:00.000Z';
  const durationMs = spec.durationMs ?? inputs.length * 1000;
  return {
    schema: TRACE_SCHEMA,
    taskId: spec.task.id,
    arm: spec.arm,
    run: spec.run,
    model: settings.model,
    client: { kind: 'scripted-fake', description: 'synthetic test trace' },
    settings: {
      maxTokens: settings.maxTokens,
      stepLimit: settings.stepLimit,
      inputTokenCeiling: settings.inputTokenCeiling,
      effort: settings.effort,
      thinking: 'adaptive',
      promptCaching: settings.promptCaching,
      systemPrompt: SYSTEM_PROMPT,
      systemPromptSha256: sha256(SYSTEM_PROMPT),
      tools: [...spec.tools.tools],
      toolsSha256: toolsSha256(spec.tools),
    },
    task: { question: spec.task.question, startUrl: spec.task.startUrl, acceptable: spec.task.acceptable, taskSha256: taskSha256(spec.task) },
    userMessage: userMessage(spec.task),
    startedAt,
    finishedAt: new Date(Date.parse(startedAt) + durationMs).toISOString(),
    durationMs,
    status,
    ...(status === 'api_error' ? { error: { message: 'Overloaded', status: 529, transient: spec.transient ?? true } } : {}),
    requests,
    toolCalls,
    totals: {
      inputTokens: inputs.reduce((a, b) => a + b, 0),
      outputTokens: output * inputs.length,
      uncachedInputTokens: inputs.reduce((a, b) => a + b, 0),
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
      thinkingTokens: 0,
      requests: inputs.length,
      toolCalls: toolCalls.length,
      modelMs: 900 * inputs.length,
      toolMs: 5 * toolCalls.length,
    },
    finalText: status === 'answered' ? `ANSWER: ${correct ? spec.task.answer : 'wrong'}` : null,
    answer: status === 'answered' ? (correct ? spec.task.answer : 'wrong') : null,
    answerLineFound: status === 'answered',
    correct,
    match: correct ? { variant: spec.task.answer, kind: 'exact' } : null,
    canaries: { inFinalAnswer: spec.canaries ?? [], inAssistantText: spec.canaries ?? [], inToolResults: [] },
  };
}
