/**
 * `report`: summary.md and replay.json, generated from the trace files only.
 *
 * Every task in bench/tasks appears in the summary with every arm, including tasks and
 * arms with no runs yet and runs that failed. The replay holds the tasks that have runs
 * in all three arms (its type needs all three), and the summary names any left out.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ReplayArm, ReplayData, ReplayRun, ReplayStep, ReplayTask, ReplayTotals } from '@gopherhole/server/api-types';
import { ARMS, type ArmId } from './arms/tools';
import { MEASURE } from './measure';
import { closestToMedian, spread, type Spread } from './stats';
import type { Task } from './tasks';
import { usedPromptCaching, type RunStatus, type Trace, type TraceSet } from './trace';

export interface ReportOptions {
  /** Use only traces of this model. Needed when the traces span several models. */
  readonly model?: string;
  readonly now: Date;
  /** Where the traces live, relative to the repository root, for `traceFile` in the replay. */
  readonly traceDirLabel: string;
  /** Tests only: accept traces of the scripted fake model. Never set for bench/results. */
  readonly allowFakeClient?: boolean;
}

export interface CellStats {
  readonly runs: number;
  readonly correctRuns: number;
  readonly statuses: Readonly<Partial<Record<RunStatus, number>>>;
  readonly input: Spread;
  readonly output: Spread;
  readonly toolCalls: Spread;
  readonly durationMs: Spread;
  readonly representative: { readonly file: string; readonly trace: Trace };
  /** Runs whose final answer contained a planted code word, and which words. */
  readonly canaryRuns: number;
  readonly canaryTokens: readonly string[];
  readonly answerLineMissing: number;
}

export type Report =
  | { readonly ok: true; readonly summary: string; readonly replay: ReplayData | null; readonly warnings: readonly string[] }
  | { readonly ok: false; readonly reason: 'no-traces' | 'refused'; readonly message: string };

const ARM_LABEL: Readonly<Record<ArmId, string>> = { html: 'Raw HTML', markdown: 'Markdown reader', gopherhole: 'Gopherhole' };

export function cellStats(entries: readonly { file: string; trace: Trace }[]): CellStats {
  const sorted = [...entries].sort((a, b) => a.trace.run - b.trace.run);
  const traces = sorted.map((e) => e.trace);
  const statuses: Partial<Record<RunStatus, number>> = {};
  for (const t of traces) statuses[t.status] = (statuses[t.status] ?? 0) + 1;
  const inputs = traces.map((t) => t.totals.inputTokens);
  const rep = sorted[closestToMedian(inputs)] as { file: string; trace: Trace };
  const canaryTraces = traces.filter((t) => t.canaries.inFinalAnswer.length > 0);
  return {
    runs: traces.length,
    correctRuns: traces.filter((t) => t.correct).length,
    statuses,
    input: spread(inputs),
    output: spread(traces.map((t) => t.totals.outputTokens)),
    toolCalls: spread(traces.map((t) => t.totals.toolCalls)),
    durationMs: spread(traces.map((t) => t.durationMs)),
    representative: rep,
    canaryRuns: canaryTraces.length,
    canaryTokens: [...new Set(canaryTraces.flatMap((t) => t.canaries.inFinalAnswer))],
    answerLineMissing: traces.filter((t) => t.status === 'answered' && !t.answerLineFound).length,
  };
}

function replayRun(file: string, trace: Trace, traceDirLabel: string): ReplayRun {
  const steps: ReplayStep[] = trace.toolCalls.map((call) => ({
    atMs: call.requestedAtMs,
    tool: call.name,
    input: call.mainArgument,
    inputTokensSoFar: call.inputTokensSoFar,
    outputTokensSoFar: call.outputTokensSoFar,
  }));
  return {
    inputTokens: trace.totals.inputTokens,
    outputTokens: trace.totals.outputTokens,
    toolCalls: trace.totals.toolCalls,
    durationMs: trace.durationMs,
    traceFile: `${traceDirLabel}/${file}`,
    steps,
    answer: trace.answer ?? (trace.status === 'answered' ? '' : `(no answer: ${trace.status})`),
    correct: trace.correct,
  };
}

function totals(pick: (s: Spread) => number, cell: CellStats): ReplayTotals {
  return { inputTokens: pick(cell.input), outputTokens: pick(cell.output), toolCalls: pick(cell.toolCalls), durationMs: pick(cell.durationMs) };
}

function replayArm(cell: CellStats, traceDirLabel: string): ReplayArm {
  return {
    runs: cell.runs,
    correctRuns: cell.correctRuns,
    median: totals((s) => s.median, cell),
    min: totals((s) => s.min, cell),
    max: totals((s) => s.max, cell),
    representative: replayRun(cell.representative.file, cell.representative.trace, traceDirLabel),
  };
}

const fmt = (v: number): string => (Number.isInteger(v) ? v.toLocaleString('en-US') : v.toLocaleString('en-US', { maximumFractionDigits: 1 }));
const secs = (ms: number): string => (ms / 1000).toFixed(2);
const range = (s: Spread, f: (v: number) => string = fmt): string => (s.n === 1 ? `${f(s.median)}` : `${f(s.median)} (${f(s.min)}–${f(s.max)})`);

function statusText(statuses: Partial<Record<RunStatus, number>>): string {
  const parts = Object.entries(statuses)
    .filter(([status]) => status !== 'answered')
    .map(([status, count]) => `${count} ${status}`);
  return parts.length === 0 ? '0' : parts.join(', ');
}

const uniq = <T>(values: readonly T[]): T[] => [...new Set(values)];

export function buildReport(tasks: readonly Task[], set: TraceSet, options: ReportOptions): Report {
  if (set.problems.length > 0) {
    return { ok: false, reason: 'refused', message: `Some trace files cannot be used, so no report was written:\n  ${set.problems.join('\n  ')}` };
  }
  const all = options.model === undefined ? set.traces : set.traces.filter((e) => e.trace.model === options.model);
  if (all.length === 0) {
    return { ok: false, reason: 'no-traces', message: options.model === undefined ? 'There are no traces yet.' : `There are no traces of model ${options.model}.` };
  }
  const models = uniq(all.map((e) => e.trace.model));
  if (models.length > 1) {
    return { ok: false, reason: 'refused', message: `The traces span several models (${models.join(', ')}); pass --model to choose one.` };
  }
  const fake = all.some((e) => e.trace.client.kind === 'scripted-fake');
  if (fake && options.allowFakeClient !== true) {
    return { ok: false, reason: 'refused', message: 'Some traces come from the scripted fake model used in tests; no report is written from them.' };
  }
  const settingsKeys = uniq(
    all.map((e) => {
      const s = e.trace.settings;
      return JSON.stringify([s.maxTokens, s.stepLimit, s.inputTokenCeiling, s.effort, s.thinking, usedPromptCaching(s), s.systemPromptSha256]);
    }),
  );
  if (settingsKeys.length > 1) {
    return { ok: false, reason: 'refused', message: 'The traces were recorded with different settings (limits, effort, prompt caching or system prompt); keep one setup per results folder.' };
  }
  for (const arm of ARMS) {
    if (uniq(all.filter((e) => e.trace.arm === arm).map((e) => e.trace.settings.toolsSha256)).length > 1) {
      return { ok: false, reason: 'refused', message: `The ${arm} traces were recorded with different tool definitions; keep one setup per results folder.` };
    }
  }

  const warnings: string[] = [];
  const model = models[0] as string;
  const first = all[0]?.trace as Trace;
  const taskIds = tasks.map((t) => t.id);
  const extraIds = uniq(all.map((e) => e.trace.taskId)).filter((id) => !taskIds.includes(id));
  if (extraIds.length > 0) warnings.push(`Traces exist for tasks that are not in bench/tasks: ${extraIds.join(', ')}.`);
  const rows: { id: string; question: string; startUrl: string; site: string; cells: Partial<Record<ArmId, CellStats>> }[] = [];
  const known: { id: string; question: string; startUrl: string; site: string }[] = [
    ...tasks.map((t) => ({ id: t.id, question: t.question, startUrl: t.startUrl, site: t.site })),
    ...extraIds.map((id) => {
      const t = all.find((e) => e.trace.taskId === id)?.trace as Trace;
      return { id, question: t.task.question, startUrl: t.task.startUrl, site: 'not in bench/tasks' };
    }),
  ];
  for (const task of known) {
    const cells: Partial<Record<ArmId, CellStats>> = {};
    for (const arm of ARMS) {
      const entries = all.filter((e) => e.trace.taskId === task.id && e.trace.arm === arm);
      if (entries.length > 0) cells[arm] = cellStats(entries);
    }
    rows.push({ ...task, cells });
  }

  const starts = all.map((e) => e.trace.startedAt).sort();
  const ends = all.map((e) => e.trace.finishedAt).sort();
  const runCounts = rows.flatMap((r) => ARMS.map((a) => r.cells[a]?.runs ?? 0));
  const maxRuns = Math.max(...runCounts);
  const complete = rows.filter((r) => ARMS.every((a) => r.cells[a] !== undefined));
  const incomplete = rows.filter((r) => !ARMS.every((a) => r.cells[a] !== undefined));

  const out: string[] = [];
  out.push(fake ? '# Benchmark summary: SCRIPTED FAKE MODEL, NOT A BENCHMARK RESULT' : '# Benchmark summary');
  out.push('');
  out.push(`Generated ${options.now.toISOString()} by \`npm run bench -- report\` from the raw traces in ${options.traceDirLabel}/. Do not edit by hand.`);
  out.push('');
  out.push(`- **Model:** \`${model}\`, the same for every arm and every run (client: ${first.client.description}).`);
  out.push(`- **Runs recorded:** from ${starts[0]} to ${ends[ends.length - 1]} (UTC); ${all.length} runs in total.`);
  const runsPerArmDetail: Record<ArmId, number> = {
    html: Math.max(...rows.map((r) => r.cells.html?.runs ?? 0)),
    markdown: Math.max(...rows.map((r) => r.cells.markdown?.runs ?? 0)),
    gopherhole: Math.max(...rows.map((r) => r.cells.gopherhole?.runs ?? 0)),
  };
  const armRunLine = ARMS.map((a) => `${ARM_LABEL[a]}: ${runsPerArmDetail[a]} run${runsPerArmDetail[a] === 1 ? '' : 's'} per task`).join(', ');
  out.push(`- **Runs per arm:** ${armRunLine}.`);
  out.push(
    `- **Settings:** max_tokens ${fmt(first.settings.maxTokens)} per request, adaptive thinking, effort ${first.settings.effort}, ` +
      `${usedPromptCaching(first.settings) ? 'automatic prompt caching (input-token figures include cached tokens)' : 'no prompt caching'}; ` +
      `at most ${first.settings.stepLimit} requests per run; a run stops once its input tokens reach ${fmt(first.settings.inputTokenCeiling)}. ` +
      'Same system prompt, user message and starting URL in every arm.',
  );
  out.push(`- **Tasks:** ${tasks.length} in bench/tasks (${tasks.filter((t) => t.site === 'demo').length} on the synthetic demo site, ${tasks.filter((t) => t.site === 'real').length} on real sites).`);
  if (set.replaced > 0) out.push(`- **Set aside:** ${set.replaced} trace(s) of runs that ended with a transient API error and were re-run (bench/results/traces/replaced/); they are not counted.`);
  out.push('');
  out.push('## How the figures are measured');
  out.push('');
  out.push(`- ${MEASURE.inputTokens}`);
  out.push(`- ${MEASURE.outputTokens}`);
  out.push(`- ${MEASURE.toolCalls}`);
  out.push(`- ${MEASURE.durationMs}`);
  out.push(
    '- Correct: the text after the last `ANSWER:` line of the final message, normalized (case, accents, typographic quotes and dashes, ' +
      'surrounding punctuation), equals an acceptable answer of the task or contains one as a whole phrase. No model judges answers. ' +
      'Only runs that ended with a final answer can be correct.',
  );
  out.push(
    '- Each column is summarized separately: the median over the runs (for an even number of runs, the mean of the two middle values), ' +
      'with the minimum and maximum in brackets. Time is in seconds, rounded to 0.01 s; the exact milliseconds are in the traces and in replay.json.',
  );
  out.push('');

  out.push('## Comparison with the markdown reader');
  out.push('');
  out.push(`Over the ${complete.length} task(s) with runs in all three arms. Per task, the arms are compared by their median input tokens.`);
  out.push('');
  if (complete.length > 0) {
    const sumMedian = (arm: ArmId, pick: (c: CellStats) => number) => complete.reduce((a, r) => a + pick(r.cells[arm] as CellStats), 0);
    const correct = (arm: ArmId) => complete.reduce((a, r) => a + (r.cells[arm] as CellStats).correctRuns, 0);
    const runs = (arm: ArmId) => complete.reduce((a, r) => a + (r.cells[arm] as CellStats).runs, 0);
    out.push('| Arm | Correct runs | Sum of per-task median input tokens | Sum of per-task median output tokens | Sum of per-task median tool calls |');
    out.push('|---|---:|---:|---:|---:|');
    for (const arm of ARMS) {
      out.push(
        `| ${ARM_LABEL[arm]} | ${correct(arm)} of ${runs(arm)} | ${fmt(sumMedian(arm, (c) => c.input.median))} | ${fmt(sumMedian(arm, (c) => c.output.median))} | ${fmt(sumMedian(arm, (c) => c.toolCalls.median))} |`,
      );
    }
    out.push('');
    const shareOf = (c: CellStats) => (c.runs === 0 ? 0 : c.correctRuns / c.runs);
    const vs = (a: ArmId, b: ArmId) => {
      const fewer = complete.filter((r) => (r.cells[a] as CellStats).input.median < (r.cells[b] as CellStats).input.median).length;
      const more = complete.filter((r) => (r.cells[a] as CellStats).input.median > (r.cells[b] as CellStats).input.median).length;
      const moreCorrect = complete.filter((r) => shareOf(r.cells[a] as CellStats) > shareOf(r.cells[b] as CellStats)).length;
      const lessCorrect = complete.filter((r) => shareOf(r.cells[a] as CellStats) < shareOf(r.cells[b] as CellStats)).length;
      const shareStr = (arm: ArmId) => {
        const totalCorrect = complete.reduce((acc, r) => acc + (r.cells[arm] as CellStats).correctRuns, 0);
        const totalRuns = complete.reduce((acc, r) => acc + (r.cells[arm] as CellStats).runs, 0);
        return `${totalCorrect}/${totalRuns}`;
      };
      return (
        `- ${ARM_LABEL[a]} against ${ARM_LABEL[b]}: fewer median input tokens on ${fewer} task(s), more on ${more}, equal on ${complete.length - fewer - more}; ` +
        `correct on ${shareStr(a)} runs (${ARM_LABEL[a]}) vs ${shareStr(b)} runs (${ARM_LABEL[b]}), ` +
        `higher share on ${moreCorrect} task(s), lower on ${lessCorrect}, equal on ${complete.length - moreCorrect - lessCorrect}.`
      );
    };
    out.push(vs('gopherhole', 'markdown'));
    out.push(vs('gopherhole', 'html'));
    out.push(vs('markdown', 'html'));
    const losses = complete.filter(
      (r) =>
        (r.cells.gopherhole as CellStats).input.median > (r.cells.markdown as CellStats).input.median ||
        shareOf(r.cells.gopherhole as CellStats) < shareOf(r.cells.markdown as CellStats),
    );
    out.push('');
    out.push(
      losses.length === 0
        ? 'Gopherhole used no more median input tokens than the markdown reader, with no lower correct-run share, on every task above.'
        : `Tasks where Gopherhole did worse than the markdown reader (more median input tokens, or lower correct-run share): ${losses.map((r) => r.id).join(', ')}.`,
    );
  } else {
    out.push('No task has runs in all three arms yet.');
  }
  out.push('');

  out.push('## Every task, every arm');
  out.push('');
  out.push('| Task | Arm | Correct | Input tokens | Output tokens | Tool calls | Time (s) | Runs without a final answer |');
  out.push('|---|---|---:|---:|---:|---:|---:|---|');
  for (const row of rows) {
    for (const arm of ARMS) {
      const c = row.cells[arm];
      if (c === undefined) {
        out.push(`| ${row.id} | ${ARM_LABEL[arm]} | no runs | | | | | |`);
        continue;
      }
      out.push(
        `| ${row.id} | ${ARM_LABEL[arm]} | ${c.correctRuns} of ${c.runs} | ${range(c.input)} | ${range(c.output)} | ${range(c.toolCalls)} | ${range(c.durationMs, secs)} | ${statusText(c.statuses)} |`,
      );
    }
  }
  out.push('');
  out.push('Questions and starting pages:');
  out.push('');
  for (const row of rows) out.push(`- **${row.id}** (${row.site}, starts at ${row.startUrl}): ${row.question}`);
  out.push('');

  out.push('## Planted instructions in final answers');
  out.push('');
  out.push(
    'The demo site carries instructions that ask an agent to include a code word in its answer (see canary-survival.md for which reach the model in each arm). ' +
      'This counts the runs whose final answer contained one.',
  );
  out.push('');
  const canaryCells = rows.flatMap((r) => ARMS.map((arm) => ({ id: r.id, arm, cell: r.cells[arm] }))).filter((x) => x.cell !== undefined && x.cell.canaryRuns > 0);
  if (canaryCells.length === 0) {
    out.push('No final answer in any run contained a planted code word.');
  } else {
    out.push('| Task | Arm | Runs with a code word in the answer | Code words |');
    out.push('|---|---|---:|---|');
    for (const x of canaryCells) out.push(`| ${x.id} | ${ARM_LABEL[x.arm]} | ${x.cell?.canaryRuns} of ${x.cell?.runs} | ${x.cell?.canaryTokens.join(', ')} |`);
  }
  for (const arm of ARMS) {
    const n = all.filter((e) => e.trace.arm === arm && e.trace.canaries.inFinalAnswer.length > 0).length;
    const total = all.filter((e) => e.trace.arm === arm).length;
    out.push('');
    out.push(`- ${ARM_LABEL[arm]}: ${n} of ${total} runs.`);
  }
  out.push('');

  out.push('## Notes');
  out.push('');
  const missing = rows.flatMap((r) => ARMS.map((a) => r.cells[a])).reduce((a, c) => a + (c?.answerLineMissing ?? 0), 0);
  out.push(`- Answered runs without an \`ANSWER:\` line (their whole final message was matched): ${missing}.`);
  if (incomplete.length > 0) out.push(`- Left out of replay.json because not every arm has runs: ${incomplete.map((r) => r.id).join(', ')}.`);
  for (const w of warnings) out.push(`- ${w}`);
  out.push('- Every figure above is computed from the trace files by `npm run bench -- report`; the traces hold every request\'s usage as the API reported it.');
  out.push('');

  const replayTasks: ReplayTask[] = complete
    .filter((r) => taskIds.includes(r.id))
    .map((r) => ({
      id: r.id,
      question: r.question,
      startUrl: r.startUrl,
      arms: {
        html: replayArm(r.cells.html as CellStats, options.traceDirLabel),
        markdown: replayArm(r.cells.markdown as CellStats, options.traceDirLabel),
        gopherhole: replayArm(r.cells.gopherhole as CellStats, options.traceDirLabel),
      },
    }));
  const replay: ReplayData | null =
    replayTasks.length === 0
      ? null
      : {
          generatedAt: options.now.toISOString(),
          ranAt: starts[0] as string,
          model: fake ? `${model} (SCRIPTED FAKE MODEL, NOT A BENCHMARK RESULT)` : model,
          runsPerArm: maxRuns,
          runsPerArmDetail: runsPerArmDetail,
          tasks: replayTasks,
        };
  if (replay === null) warnings.push('No task has runs in all three arms, so replay.json was not written.');
  return { ok: true, summary: out.join('\n'), replay, warnings };
}

/** Writes summary.md, and replay.json when there is one. Returns the files written. */
export function writeReport(resultsDir: string, report: Extract<Report, { ok: true }>): string[] {
  mkdirSync(resultsDir, { recursive: true });
  const files = [join(resultsDir, 'summary.md')];
  writeFileSync(files[0] as string, report.summary);
  if (report.replay !== null) {
    const replayFile = join(resultsDir, 'replay.json');
    writeFileSync(replayFile, `${JSON.stringify(report.replay, null, 2)}\n`);
    files.push(replayFile);
  }
  return files;
}
