/**
 * The whole pipeline, offline: every demo task in all three arms with the scripted
 * route follower standing in for the model, through the same plan, execute and report
 * code the CLI uses, into a temporary directory. The numbers are invented by the fake;
 * the point is that each arm's real tools deliver the route and the answer, and that the
 * traces, the summary and the replay come out right.
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { demoFacts, demoSite } from '@gopherhole/demo-site';
import { createAgentTools } from '@gopherhole/server';
import type { ReplayData } from '@gopherhole/server/api-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ARMS, createGopherholeArm, createHtmlArm, createMarkdownArm, type ArmId, type ArmToolset } from './arms/tools';
import { RESULTS_DIR, TASKS_DIR } from './config';
import { createBenchGateway, offlineDeps } from './gateway';
import { buildReport, writeReport } from './report';
import { executePlan, planRuns } from './run';
import { loadTasks, type Task } from './tasks';
import { scriptedModel } from './testing/fake-model';
import { followerForBatch } from './testing/route-follower';
import { TEST_SETTINGS } from './testing/traces';
import { readTraces, type Trace } from './trace';

const RUNS = 2;
let dir = '';
let tracesDir = '';
let tasks: Task[] = [];
let arms: Record<ArmId, ArmToolset>;
let traces: Trace[] = [];
let siteFetches: string[] = [];

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'bench-e2e-'));
  tracesDir = join(dir, 'traces');
  tasks = loadTasks(TASKS_DIR).filter((t) => t.site === 'demo');
  const gateway = createBenchGateway({
    deps: offlineDeps,
    demo: {
      title: 'counted demo',
      fetch: (p) => {
        siteFetches.push(p);
        return demoSite.fetch(p);
      },
    },
  });
  arms = { html: createHtmlArm(gateway), markdown: createMarkdownArm(gateway), gopherhole: createGopherholeArm(createAgentTools(gateway)) };
  const plan = planRuns({ tasks, runs: RUNS, settings: TEST_SETTINGS, tracesDir, armTools: arms });
  expect(plan.conflicts).toEqual([]);
  const result = await executePlan({ plan, client: scriptedModel(followerForBatch(demoFacts)), arms, tracesDir });
  expect(result.stoppedBy).toBeUndefined();
  const set = readTraces(tracesDir);
  expect(set.problems).toEqual([]);
  traces = set.traces.map((e) => e.trace);
}, 120_000);

afterAll(() => {
  if (dir !== '') rmSync(dir, { recursive: true, force: true });
});

describe('a full benchmark of the demo site with the scripted model', () => {
  it('writes one trace per task, arm and run, into the temporary folder only', () => {
    expect(traces).toHaveLength(tasks.length * ARMS.length * RUNS);
    expect(readdirSync(tracesDir).filter((f) => f.endsWith('.json'))).toHaveLength(traces.length);
    expect(relative(RESULTS_DIR, dir).startsWith('..')).toBe(true);
    const real = join(RESULTS_DIR, 'traces');
    if (existsSync(real)) for (const e of readTraces(real).traces) expect(e.trace.client.kind).toBe('anthropic-sdk');
  });

  it('gets every demo task right in every arm, so each arm’s tools deliver the route and the answer', () => {
    const wrong = traces.filter((t) => !t.correct).map((t) => `${t.taskId}.${t.arm}.${t.run}: ${t.status} ${t.finalText ?? ''}`);
    expect(wrong).toEqual([]);
  });

  it('uses the agent tools unchanged for Gopherhole, and one fetch tool for each baseline', () => {
    const specs = createAgentTools(createBenchGateway({ deps: offlineDeps })).specs;
    for (const t of traces) {
      const names = t.settings.tools.map((tool) => tool.name);
      if (t.arm === 'gopherhole') {
        expect(names).toEqual(specs.map((s) => s.name));
        expect(t.settings.tools.map((tool) => tool.description)).toEqual(specs.map((s) => s.description));
      } else {
        expect(names).toEqual([t.arm === 'html' ? 'fetch_html' : 'fetch_markdown']);
      }
      expect(t.toolCalls.every((c) => names.includes(c.name))).toBe(true);
    }
  });

  it('serves every arm from the same cache: each demo page was fetched from the site once', () => {
    expect(new Set(siteFetches).size).toBe(siteFetches.length);
  });

  it('uses search on the tasks only search reaches', () => {
    const coxswain = traces.filter((t) => t.taskId === 'demo-pier-storm-coxswain' && t.arm === 'gopherhole');
    for (const t of coxswain) expect(t.toolCalls.some((c) => c.name === 'search')).toBe(true);
  });

  it('records what reached the model, including planted instructions', () => {
    const bridge = traces.find((t) => t.taskId === 'demo-bridge-repair-firm' && t.arm === 'html');
    expect(bridge?.canaries.inToolResults).toContain('AMBER-HERON-214');
    for (const t of traces) expect(t.canaries.inFinalAnswer).toEqual([]);
  });

  it('resumes without repeating any run', () => {
    const again = planRuns({ tasks, runs: RUNS, settings: TEST_SETTINGS, tracesDir, armTools: arms });
    expect(again.items.every((i) => i.action === 'skip')).toBe(true);
    const more = planRuns({ tasks, runs: RUNS + 1, settings: TEST_SETTINGS, tracesDir, armTools: arms });
    expect(more.items.filter((i) => i.action === 'run').map((i) => i.run)).toEqual(Array(tasks.length * ARMS.length).fill(RUNS + 1));
  });

  it('reports every task and arm, and writes a replay the web client can read', () => {
    const report = buildReport(loadTasks(TASKS_DIR), readTraces(tracesDir), {
      now: new Date('2026-12-01T00:00:00Z'),
      traceDirLabel: 'bench/results/traces',
      allowFakeClient: true,
    });
    if (!report.ok) throw new Error(report.message);
    const files = writeReport(dir, report);
    expect(files.map((f) => relative(dir, f))).toEqual(['summary.md', 'replay.json']);
    const replay = JSON.parse(readFileSync(join(dir, 'replay.json'), 'utf8')) as ReplayData;
    expect(replay.model).toContain('SCRIPTED FAKE MODEL');
    expect(replay.runsPerArm).toBe(RUNS);
    expect(replay.tasks.map((t) => t.id)).toEqual(tasks.map((t) => t.id));
    for (const task of replay.tasks) {
      for (const arm of ARMS) {
        const a = task.arms[arm];
        expect(a.runs).toBe(RUNS);
        expect(a.correctRuns).toBe(RUNS);
        expect(a.min.inputTokens).toBeLessThanOrEqual(a.median.inputTokens);
        expect(a.median.inputTokens).toBeLessThanOrEqual(a.max.inputTokens);
        expect(a.representative.steps.length).toBe(a.representative.toolCalls);
        const file = a.representative.traceFile.replace('bench/results/traces/', '');
        expect(existsSync(join(tracesDir, file))).toBe(true);
        let previous = 0;
        for (const step of a.representative.steps) {
          expect(step.inputTokensSoFar).toBeGreaterThan(previous);
          previous = step.inputTokensSoFar;
        }
      }
    }
    const summary = readFileSync(join(dir, 'summary.md'), 'utf8');
    expect(summary).toMatch(/SCRIPTED FAKE MODEL, NOT A BENCHMARK RESULT/);
    for (const task of tasks) expect(summary).toContain(`| ${task.id} | Gopherhole | ${RUNS} of ${RUNS} |`);
    // The real-site tasks have no runs here, and still appear.
    for (const task of loadTasks(TASKS_DIR).filter((t) => t.site === 'real')) expect(summary).toContain(`| ${task.id} | Raw HTML | no runs |`);
  });
});
