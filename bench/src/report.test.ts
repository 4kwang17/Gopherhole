import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { demoFacts } from '@gopherhole/demo-site';
import { createAgentTools } from '@gopherhole/server';
import type { ReplayData } from '@gopherhole/server/api-types';
import { afterEach, describe, expect, it } from 'vitest';
import { ARMS, createGopherholeArm, createHtmlArm, createMarkdownArm, type ArmId, type ArmToolset } from './arms/tools';
import { createBenchGateway, offlineDeps } from './gateway';
import { buildReport, cellStats, writeReport } from './report';
import { demoTask, type Task } from './tasks';
import { fakeTrace, TEST_SETTINGS } from './testing/traces';
import type { Trace, TraceSet } from './trace';

const temps: string[] = [];
afterEach(() => {
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
});

const gateway = createBenchGateway({ deps: offlineDeps });
const tools: Record<ArmId, ArmToolset> = {
  html: createHtmlArm(gateway),
  markdown: createMarkdownArm(gateway),
  gopherhole: createGopherholeArm(createAgentTools(gateway)),
};
const tasks: Task[] = demoFacts.slice(0, 3).map(demoTask);
const [t1, t2, t3] = tasks as [Task, Task, Task];
const NOW = new Date('2026-12-01T10:00:00.000Z');
const OPTIONS = { now: NOW, traceDirLabel: 'bench/results/traces', allowFakeClient: true } as const;

function set(traces: readonly Trace[], replaced = 0): TraceSet {
  return { traces: traces.map((trace) => ({ file: `${trace.taskId}.${trace.arm}.${trace.run}.json`, trace })), problems: [], replaced };
}

/** Three runs per arm on t1 and t2, made up so that Gopherhole loses t2 to the markdown reader. */
function fixture(): Trace[] {
  const out: Trace[] = [];
  const inputs: Record<ArmId, number[][]> = {
    html: [[1000, 90_000], [1000, 95_000], [1000, 80_000]],
    markdown: [[1000, 4000], [1000, 4500], [1000, 3500]],
    gopherhole: [[1000, 1200, 1400], [1000, 1300, 1600, 1700], [1000, 1100]],
  };
  for (const arm of ARMS) {
    inputs[arm].forEach((inp, i) => out.push(fakeTrace({ task: t1, arm, run: i + 1, tools: tools[arm], inputs: inp, durationMs: 1000 * (i + 1) })));
  }
  out.push(fakeTrace({ task: t2, arm: 'html', run: 1, tools: tools.html, inputs: [1000, 50_000] }));
  out.push(fakeTrace({ task: t2, arm: 'markdown', run: 1, tools: tools.markdown, inputs: [1000, 2000] }));
  out.push(fakeTrace({ task: t2, arm: 'gopherhole', run: 1, tools: tools.gopherhole, inputs: [1000, 1500, 2500], status: 'step_limit', correct: false, canaries: ['THISTLE-CRAB-791'] }));
  out.push(fakeTrace({ task: t3, arm: 'html', run: 1, tools: tools.html }));
  return out;
}

describe('cellStats', () => {
  it('summarizes each column separately and picks the run closest to the median input', () => {
    const traces = fixture().filter((t) => t.taskId === t1.id && t.arm === 'gopherhole');
    const cell = cellStats(set(traces).traces);
    // inputs per run: 3600, 5600, 2100 → median 3600 (run 1)
    expect(cell.input).toEqual({ median: 3600, min: 2100, max: 5600, n: 3 });
    expect(cell.toolCalls).toEqual({ median: 2, min: 1, max: 3, n: 3 });
    expect(cell.durationMs).toEqual({ median: 2000, min: 1000, max: 3000, n: 3 });
    expect(cell.representative.trace.run).toBe(1);
    expect(cell.correctRuns).toBe(3);
  });
});

describe('buildReport', () => {
  it('writes nothing when there are no traces', () => {
    const report = buildReport(tasks, set([]), OPTIONS);
    expect(report).toEqual({ ok: false, reason: 'no-traces', message: 'There are no traces yet.' });
  });

  it('refuses traces of the scripted fake model unless a test allows it', () => {
    const report = buildReport(tasks, set(fixture()), { now: NOW, traceDirLabel: 'bench/results/traces' });
    expect(report.ok).toBe(false);
    if (!report.ok) expect(report.message).toMatch(/scripted fake model/);
  });

  it('refuses unusable trace files, several models, or mixed settings', () => {
    const bad: TraceSet = { traces: [], problems: ['x.html.1.json: not valid JSON'], replaced: 0 };
    expect(buildReport(tasks, bad, OPTIONS)).toMatchObject({ ok: false, reason: 'refused' });
    const twoModels = [...fixture(), fakeTrace({ task: t3, arm: 'markdown', run: 1, tools: tools.markdown, settings: { ...TEST_SETTINGS, model: 'other' } })];
    const r = buildReport(tasks, set(twoModels), OPTIONS);
    expect(r).toMatchObject({ ok: false, reason: 'refused' });
    if (!r.ok) expect(r.message).toMatch(/several models/);
    expect(buildReport(tasks, set(twoModels), { ...OPTIONS, model: 'test-model' }).ok).toBe(true);
    const mixed = [...fixture(), fakeTrace({ task: t3, arm: 'markdown', run: 1, tools: tools.markdown, settings: { ...TEST_SETTINGS, stepLimit: 5 } })];
    expect(buildReport(tasks, set(mixed), OPTIONS)).toMatchObject({ ok: false, reason: 'refused' });
    const cachingMixed = [...fixture(), fakeTrace({ task: t3, arm: 'markdown', run: 1, tools: tools.markdown, settings: { ...TEST_SETTINGS, promptCaching: true } })];
    expect(buildReport(tasks, set(cachingMixed), OPTIONS)).toMatchObject({ ok: false, reason: 'refused' });
  });

  it('says whether the runs used prompt caching', () => {
    const plain = buildReport(tasks, set(fixture()), OPTIONS);
    if (!plain.ok) throw new Error(plain.message);
    expect(plain.summary).toMatch(/no prompt caching/);
    const cached = fixture().map((t) => ({ ...t, settings: { ...t.settings, promptCaching: true } }));
    const report = buildReport(tasks, set(cached), OPTIONS);
    if (!report.ok) throw new Error(report.message);
    expect(report.summary).toMatch(/automatic prompt caching/);
  });

  it('shows every task and every arm, losses and missing runs included', () => {
    const report = buildReport(tasks, set(fixture(), 2), OPTIONS);
    if (!report.ok) throw new Error(report.message);
    const s = report.summary;
    expect(s).toMatch(/^# Benchmark summary: SCRIPTED FAKE MODEL, NOT A BENCHMARK RESULT/);
    expect(s).toContain('**Model:** `test-model`');
    expect(s).toContain('from 2026-11-28T00:00:00.000Z');
    expect(s).toContain('**Set aside:** 2 trace(s)');
    for (const task of tasks) for (const label of ['Raw HTML', 'Markdown reader', 'Gopherhole']) expect(s).toContain(`| ${task.id} | ${label} |`);
    expect(s).toContain(`| ${t1.id} | Gopherhole | 3 of 3 | 3,600 (2,100–5,600) |`);
    expect(s).toContain(`| ${t2.id} | Gopherhole | 0 of 1 | 5,000 |`);
    expect(s).toContain('1 step_limit');
    expect(s).toContain(`| ${t3.id} | Markdown reader | no runs |`);
    expect(s).toContain('**Runs per arm:** Raw HTML: 3 runs per task, Markdown reader: 3 runs per task, Gopherhole: 3 runs per task.');
    expect(s).toContain(`Tasks where Gopherhole did worse than the markdown reader (more median input tokens, or lower correct-run share): ${t2.id}.`);
    expect(s).toContain(`| ${t2.id} | Gopherhole | 1 of 1 | THISTLE-CRAB-791 |`);
    expect(s).toContain(`Left out of replay.json because not every arm has runs: ${t3.id}.`);
    expect(s).toContain('Input tokens of a run = the sum');
  });

  it('builds replay.json in the ReplayData shape from the traces', () => {
    const report = buildReport(tasks, set(fixture()), OPTIONS);
    if (!report.ok || report.replay === null) throw new Error('no replay');
    const replay: ReplayData = report.replay;
    expect(replay.generatedAt).toBe(NOW.toISOString());
    expect(replay.ranAt).toBe('2026-11-28T00:00:00.000Z');
    expect(replay.model).toMatch(/^test-model \(SCRIPTED FAKE MODEL/);
    expect(replay.runsPerArm).toBe(3);
    expect(replay.runsPerArmDetail).toEqual({ html: 3, markdown: 3, gopherhole: 3 });
    expect(replay.tasks.map((t) => t.id)).toEqual([t1.id, t2.id]);
    const arm = replay.tasks[0]?.arms.gopherhole;
    expect(arm?.runs).toBe(3);
    expect(arm?.median).toEqual({ inputTokens: 3600, outputTokens: 150, toolCalls: 2, durationMs: 2000 });
    expect(arm?.min.inputTokens).toBe(2100);
    expect(arm?.max.inputTokens).toBe(5600);
    const rep = arm?.representative;
    expect(rep?.traceFile).toBe(`bench/results/traces/${t1.id}.gopherhole.1.json`);
    expect(rep?.steps.map((s) => s.inputTokensSoFar)).toEqual([1000, 2200]);
    expect(rep?.steps.every((s) => s.tool === 'menu' && s.atMs >= 0)).toBe(true);
    expect(rep?.answer).toBe(t1.answer);
    expect(rep?.correct).toBe(true);
    const failed = replay.tasks[1]?.arms.gopherhole.representative;
    expect(failed?.answer).toBe('(no answer: step_limit)');
    expect(failed?.correct).toBe(false);
    for (const task of replay.tasks) {
      for (const a of ARMS) {
        const r = task.arms[a].representative;
        expect(r.traceFile.startsWith('bench/results/')).toBe(true);
        expect(r.steps).toHaveLength(r.toolCalls);
      }
    }
  });

  it('writes summary.md and replay.json, and only summary.md when no task is complete', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bench-report-'));
    temps.push(dir);
    const full = buildReport(tasks, set(fixture()), OPTIONS);
    if (!full.ok) throw new Error(full.message);
    expect(writeReport(dir, full).map((f) => f.slice(dir.length + 1))).toEqual(['summary.md', 'replay.json']);
    expect(JSON.parse(readFileSync(join(dir, 'replay.json'), 'utf8'))).toEqual(full.replay);

    const dir2 = mkdtempSync(join(tmpdir(), 'bench-report-'));
    temps.push(dir2);
    const partial = buildReport(tasks, set([fakeTrace({ task: t3, arm: 'html', run: 1, tools: tools.html })]), OPTIONS);
    if (!partial.ok) throw new Error(partial.message);
    expect(partial.replay).toBeNull();
    expect(writeReport(dir2, partial)).toHaveLength(1);
    expect(existsSync(join(dir2, 'replay.json'))).toBe(false);
  });
});
