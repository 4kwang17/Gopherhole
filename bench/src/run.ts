/**
 * `run`: plans the runs, prints the plan, and only with `--confirm` executes them.
 *
 * - Order: task by task; within a task, run 1 of every arm, then run 2, and so on. The
 *   arm order rotates with the run number (html, markdown, gopherhole; then markdown,
 *   gopherhole, html; ...), so no arm always meets a cold page cache or a fresh minute
 *   of API load.
 * - Resume: a run whose trace file exists is never repeated. `--retry-errors` re-runs only
 *   runs that ended with a transient API error (rate limit, overload, server error,
 *   timeout, dropped connection); the old trace is kept in `traces/replaced/`.
 * - Consistency: traces already in the folder must have been recorded with the same
 *   model, settings, system prompt, tools and task definitions, or the plan is refused,
 *   so one folder never mixes two setups.
 */
import { estimateTokens } from '@gopherhole/core';
import { ARMS, type ArmId, type ArmToolset } from './arms/tools';
import { userMessage, SYSTEM_PROMPT } from './prompt';
import { runOnce, SetupError, taskSha256, type Clock, type RunSettings } from './runner';
import type { ModelClient } from './model/client';
import type { Task } from './tasks';
import { readTraces, setAsideTrace, sha256, usedPromptCaching, writeTrace, type Trace } from './trace';

export interface PlannedRun {
  readonly task: Task;
  readonly arm: ArmId;
  readonly run: number;
  /** `run`: no trace yet. `skip`: a trace exists. `retry`: its trace ended with a transient API error and `--retry-errors` was given. */
  readonly action: 'run' | 'skip' | 'retry';
}

export interface Plan {
  readonly settings: RunSettings;
  readonly tasks: readonly Task[];
  readonly arms: readonly ArmId[];
  readonly runs: number;
  readonly items: readonly PlannedRun[];
  /** Reasons the plan cannot be executed; empty when it can. */
  readonly conflicts: readonly string[];
}

/** The arms of run `run`, rotated, restricted to `selected`. */
export function armOrder(run: number, selected: readonly ArmId[] = ARMS): ArmId[] {
  const k = (run - 1) % ARMS.length;
  return [...ARMS.slice(k), ...ARMS.slice(0, k)].filter((arm) => selected.includes(arm));
}

export function toolsSha256(arm: ArmToolset): string {
  return sha256(JSON.stringify([...arm.tools]));
}

export interface PlanInput {
  readonly tasks: readonly Task[];
  /** Restrict to these task ids. */
  readonly taskIds?: readonly string[];
  readonly arms?: readonly ArmId[];
  readonly runs: number;
  readonly settings: RunSettings;
  readonly tracesDir: string;
  readonly retryErrors?: boolean;
  /** Tool definitions per arm, to check the traces already recorded. */
  readonly armTools: Readonly<Record<ArmId, ArmToolset>>;
}

function settingsConflicts(trace: Trace, input: PlanInput, toolShas: Record<ArmId, string>, tasks: ReadonlyMap<string, Task>): string[] {
  const s = input.settings;
  const name = `${trace.taskId}.${trace.arm}.${trace.run}`;
  const out: string[] = [];
  if (trace.model !== s.model) out.push(`${name} was recorded with model ${trace.model}, not ${s.model}`);
  if (trace.settings.effort !== s.effort) out.push(`${name} was recorded with effort ${trace.settings.effort}, not ${s.effort}`);
  if (trace.settings.stepLimit !== s.stepLimit) out.push(`${name} was recorded with step limit ${trace.settings.stepLimit}, not ${s.stepLimit}`);
  if (trace.settings.inputTokenCeiling !== s.inputTokenCeiling) out.push(`${name} was recorded with input ceiling ${trace.settings.inputTokenCeiling}, not ${s.inputTokenCeiling}`);
  if (usedPromptCaching(trace.settings) !== s.promptCaching) {
    out.push(`${name} was recorded ${usedPromptCaching(trace.settings) ? 'with' : 'without'} prompt caching (use ${s.promptCaching ? '--no-cache' : 'the default'} or another --results folder)`);
  }
  if (trace.settings.maxTokens !== s.maxTokens) out.push(`${name} was recorded with max_tokens ${trace.settings.maxTokens}, not ${s.maxTokens}`);
  if (trace.settings.systemPromptSha256 !== sha256(SYSTEM_PROMPT)) out.push(`${name} was recorded with a different system prompt`);
  if (trace.settings.toolsSha256 !== toolShas[trace.arm]) out.push(`${name} was recorded with different ${trace.arm} tool definitions`);
  if (trace.client.kind !== 'anthropic-sdk' && trace.client.kind !== 'scripted-fake') out.push(`${name} has an unknown client`);
  const task = tasks.get(trace.taskId);
  if (task !== undefined && trace.task.taskSha256 !== taskSha256(task)) out.push(`${name} was recorded with a different definition of task ${trace.taskId}`);
  return out;
}

export function planRuns(input: PlanInput): Plan {
  const conflicts: string[] = [];
  const byId = new Map(input.tasks.map((t) => [t.id, t] as const));
  for (const id of input.taskIds ?? []) if (!byId.has(id)) conflicts.push(`unknown task id ${id}`);
  const tasks = input.taskIds === undefined ? [...input.tasks] : input.tasks.filter((t) => input.taskIds?.includes(t.id));
  const arms = input.arms ?? ARMS;
  if (!Number.isInteger(input.runs) || input.runs < 1) conflicts.push('runs must be a positive integer');

  const existing = readTraces(input.tracesDir);
  conflicts.push(...existing.problems.map((p) => `unusable trace file: ${p}`));
  const toolShas = Object.fromEntries(ARMS.map((arm) => [arm, toolsSha256(input.armTools[arm])])) as Record<ArmId, string>;
  const found = new Map<string, Trace>();
  for (const { trace } of existing.traces) {
    conflicts.push(...settingsConflicts(trace, input, toolShas, byId));
    found.set(`${trace.taskId}.${trace.arm}.${trace.run}`, trace);
  }

  const items: PlannedRun[] = [];
  for (const task of tasks) {
    for (let run = 1; run <= input.runs; run++) {
      for (const arm of armOrder(run, arms)) {
        const trace = found.get(`${task.id}.${arm}.${run}`);
        const retry = trace !== undefined && input.retryErrors === true && trace.status === 'api_error' && trace.error?.transient === true;
        items.push({ task, arm, run, action: trace === undefined ? 'run' : retry ? 'retry' : 'skip' });
      }
    }
  }
  return { settings: input.settings, tasks, arms, runs: input.runs, items, conflicts };
}

// ---------------------------------------------------------------------------
// Estimate
// ---------------------------------------------------------------------------

/** Estimated tokens of one page as an arm hands it to the model; `null` when unknown. */
export type PageTokens = (url: string, arm: ArmId) => number | null;

/** Per-request overhead of the tool-use framing, a guess. */
const FRAMING_TOKENS = 300;
/** Upper estimate = this many times the estimate of a run that loads exactly the shortest route. */
export const UPPER_FACTOR = 3;
/** Output tokens per request, a guess for the upper estimate (thinking included). */
const OUTPUT_PER_REQUEST = 4000;

export interface RunEstimate {
  readonly input: number;
  readonly output: number;
  /** Route pages whose size was unknown and counted as 0. */
  readonly unknownPages: readonly string[];
}

/**
 * Rough upper estimate of one run: a run that loads the route's pages in order, one per
 * request, then answers, times `UPPER_FACTOR`, capped at the input ceiling.
 */
export function estimateRun(task: Task, arm: ArmToolset, pageTokens: PageTokens, settings: RunSettings): RunEstimate {
  const base = estimateTokens(SYSTEM_PROMPT + JSON.stringify(arm.tools) + userMessage(task)) + FRAMING_TOKENS;
  const unknownPages: string[] = [];
  let history = 0;
  let input = base;
  for (const url of task.route) {
    const page = pageTokens(url, arm.arm);
    if (page === null) unknownPages.push(url);
    history += (page ?? 0) + FRAMING_TOKENS;
    input += base + history;
  }
  const requests = task.route.length + 1;
  return {
    input: Math.min(settings.inputTokenCeiling, UPPER_FACTOR * input),
    output: UPPER_FACTOR * requests * OUTPUT_PER_REQUEST,
    unknownPages,
  };
}

const fmt = (v: number): string => v.toLocaleString('en-US');

export function describePlan(plan: Plan, armTools: Readonly<Record<ArmId, ArmToolset>>, pageTokens: PageTokens, tracesLabel: string): string {
  const s = plan.settings;
  const todo = plan.items.filter((i) => i.action !== 'skip');
  const skipped = plan.items.length - todo.length;
  const retries = plan.items.filter((i) => i.action === 'retry').length;
  const lines: string[] = [];
  lines.push('Benchmark plan. Nothing has been sent to a model.');
  lines.push('');
  lines.push(`  Model:           ${s.model} (set BENCH_MODEL to change; every arm uses this one model)`);
  lines.push(`  Request:         max_tokens ${fmt(s.maxTokens)}, adaptive thinking, effort ${s.effort}, ${s.promptCaching ? 'automatic prompt caching' : 'no prompt caching'}, no fallbacks`);
  lines.push(`  Limits per run:  ${s.stepLimit} requests; stops once its input tokens reach ${fmt(s.inputTokenCeiling)}`);
  lines.push(`  Tasks (${plan.tasks.length}):      ${plan.tasks.map((t) => t.id).join(', ')}`);
  lines.push(`  Arms:            ${plan.arms.join(', ')}`);
  lines.push(`  Runs per arm:    ${plan.runs}`);
  lines.push(`  Runs to execute: ${todo.length} (${retries} of them re-runs after a transient API error); ${skipped} skipped because their trace exists`);
  lines.push(`  Traces go to:    ${tracesLabel}`);
  lines.push('');
  const perArm = new Map<ArmId, { runs: number; input: number; output: number }>();
  const unknown = new Set<string>();
  for (const item of todo) {
    const e = estimateRun(item.task, armTools[item.arm], pageTokens, s);
    e.unknownPages.forEach((u) => unknown.add(u));
    const acc = perArm.get(item.arm) ?? { runs: 0, input: 0, output: 0 };
    perArm.set(item.arm, { runs: acc.runs + 1, input: acc.input + e.input, output: acc.output + e.output });
  }
  lines.push('  Rough upper estimate of tokens (not a measurement):');
  lines.push('    arm          runs   input tokens   output tokens');
  let totalIn = 0;
  let totalOut = 0;
  for (const arm of plan.arms) {
    const a = perArm.get(arm) ?? { runs: 0, input: 0, output: 0 };
    totalIn += a.input;
    totalOut += a.output;
    lines.push(`    ${arm.padEnd(11)} ${String(a.runs).padStart(5)} ${fmt(a.input).padStart(14)} ${fmt(a.output).padStart(15)}`);
  }
  lines.push(`    ${'total'.padEnd(11)} ${String(todo.length).padStart(5)} ${fmt(totalIn).padStart(14)} ${fmt(totalOut).padStart(15)}`);
  lines.push('');
  lines.push(
    `  How it is estimated: a run that loads the pages of the task's shortest route in order, one per request, then answers,`,
  );
  lines.push(
    `  with page sizes from estimateTokens (bytes / 4) of what each arm returns (Gopherhole: the whole page tree), times ${UPPER_FACTOR},`,
  );
  lines.push('  capped at the per-run input ceiling. Each request re-sends the conversation, so long pages cost more the earlier they are read.');
  if (unknown.size > 0) lines.push(`  Unknown page sizes counted as 0 (run \`static\` first): ${[...unknown].join(', ')}`);
  lines.push(`  Hard bound on input: ${todo.length} runs x ${fmt(s.inputTokenCeiling)} = ${fmt(todo.length * s.inputTokenCeiling)} tokens (a run can pass the ceiling by one request).`);
  lines.push('');
  if (plan.conflicts.length > 0) {
    lines.push('  This plan cannot run:');
    for (const c of plan.conflicts) lines.push(`    - ${c}`);
    lines.push('');
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Execution
// ---------------------------------------------------------------------------

export interface ExecuteInput {
  readonly plan: Plan;
  readonly client: ModelClient;
  readonly arms: Readonly<Record<ArmId, ArmToolset>>;
  readonly tracesDir: string;
  readonly clock?: Clock;
  readonly log?: (line: string) => void;
}

export interface ExecuteResult {
  readonly written: readonly string[];
  /** Set when a setup error stopped the batch; no trace was written for that run. */
  readonly stoppedBy?: string;
}

function summaryLine(t: Trace): string {
  const verdict = t.status === 'answered' ? (t.correct ? 'correct' : 'wrong') : t.status;
  return (
    `${t.taskId} ${t.arm} #${t.run}: ${verdict}; ${fmt(t.totals.inputTokens)} in, ${fmt(t.totals.outputTokens)} out, ` +
    `${t.totals.toolCalls} tool calls, ${(t.durationMs / 1000).toFixed(1)} s` +
    (t.canaries.inFinalAnswer.length > 0 ? `; canary in answer: ${t.canaries.inFinalAnswer.join(', ')}` : '')
  );
}

export async function executePlan(input: ExecuteInput): Promise<ExecuteResult> {
  if (input.plan.conflicts.length > 0) throw new Error(`the plan has conflicts:\n  ${input.plan.conflicts.join('\n  ')}`);
  const written: string[] = [];
  const log = input.log ?? (() => {});
  for (const item of input.plan.items) {
    if (item.action === 'skip') continue;
    let trace: Trace;
    try {
      trace = await runOnce({
        task: item.task,
        arm: input.arms[item.arm],
        run: item.run,
        settings: input.plan.settings,
        client: input.client,
        ...(input.clock === undefined ? {} : { clock: input.clock }),
      });
    } catch (error) {
      if (error instanceof SetupError) return { written, stoppedBy: error.message };
      throw error;
    }
    if (item.action === 'retry') {
      const stamp = trace.startedAt.replace(/[^0-9]/g, '').slice(0, 14);
      setAsideTrace(input.tracesDir, item.task.id, item.arm, item.run, stamp);
    }
    written.push(writeTrace(input.tracesDir, trace));
    log(summaryLine(trace));
  }
  return { written };
}
