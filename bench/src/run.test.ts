import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { demoFacts } from '@gopherhole/demo-site';
import { createAgentTools } from '@gopherhole/server';
import { afterEach, describe, expect, it } from 'vitest';
import { ARMS, createGopherholeArm, createHtmlArm, createMarkdownArm, type ArmId, type ArmToolset } from './arms/tools';
import { createBenchGateway, offlineDeps } from './gateway';
import { armOrder, describePlan, estimateRun, planRuns, UPPER_FACTOR } from './run';
import { demoTask, type Task } from './tasks';
import { fakeTrace, TEST_SETTINGS } from './testing/traces';
import { writeTrace } from './trace';

const temps: string[] = [];
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), 'bench-plan-'));
  temps.push(d);
  return d;
};
afterEach(() => {
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
});

const gateway = createBenchGateway({ deps: offlineDeps });
const armTools: Record<ArmId, ArmToolset> = {
  html: createHtmlArm(gateway),
  markdown: createMarkdownArm(gateway),
  gopherhole: createGopherholeArm(createAgentTools(gateway)),
};
const tasks: Task[] = demoFacts.slice(0, 2).map(demoTask);
const [taskA, taskB] = tasks as [Task, Task];

describe('armOrder', () => {
  it('rotates the arms with the run number', () => {
    expect(armOrder(1)).toEqual(['html', 'markdown', 'gopherhole']);
    expect(armOrder(2)).toEqual(['markdown', 'gopherhole', 'html']);
    expect(armOrder(3)).toEqual(['gopherhole', 'html', 'markdown']);
    expect(armOrder(4)).toEqual(['html', 'markdown', 'gopherhole']);
  });

  it('keeps the rotation for a subset of arms', () => {
    expect(armOrder(3, ['html', 'gopherhole'])).toEqual(['gopherhole', 'html']);
  });
});

describe('planRuns', () => {
  it('plans every task, run and arm, task by task', () => {
    const plan = planRuns({ tasks, runs: 2, settings: TEST_SETTINGS, tracesDir: tempDir(), armTools });
    expect(plan.conflicts).toEqual([]);
    expect(plan.items.map((i) => `${i.task.id}.${i.arm}.${i.run}`)).toEqual([
      `${taskA.id}.html.1`,
      `${taskA.id}.markdown.1`,
      `${taskA.id}.gopherhole.1`,
      `${taskA.id}.markdown.2`,
      `${taskA.id}.gopherhole.2`,
      `${taskA.id}.html.2`,
      `${taskB.id}.html.1`,
      `${taskB.id}.markdown.1`,
      `${taskB.id}.gopherhole.1`,
      `${taskB.id}.markdown.2`,
      `${taskB.id}.gopherhole.2`,
      `${taskB.id}.html.2`,
    ]);
    expect(plan.items.every((i) => i.action === 'run')).toBe(true);
  });

  it('restricts to the tasks and arms asked for, and flags unknown task ids', () => {
    const plan = planRuns({ tasks, taskIds: [taskB.id, 'nope'], arms: ['gopherhole'], runs: 1, settings: TEST_SETTINGS, tracesDir: tempDir(), armTools });
    expect(plan.items.map((i) => `${i.task.id}.${i.arm}`)).toEqual([`${taskB.id}.gopherhole`]);
    expect(plan.conflicts).toEqual(['unknown task id nope']);
  });

  it('resumes: never repeats a run whose trace exists', () => {
    const dir = tempDir();
    writeTrace(dir, fakeTrace({ task: taskA, arm: 'markdown', run: 1, tools: armTools.markdown }));
    writeTrace(dir, fakeTrace({ task: taskA, arm: 'html', run: 2, tools: armTools.html, status: 'step_limit' }));
    const plan = planRuns({ tasks, runs: 2, settings: TEST_SETTINGS, tracesDir: dir, armTools });
    expect(plan.conflicts).toEqual([]);
    const skipped = plan.items.filter((i) => i.action === 'skip').map((i) => `${i.task.id}.${i.arm}.${i.run}`);
    expect(skipped).toEqual([`${taskA.id}.markdown.1`, `${taskA.id}.html.2`]);
    expect(plan.items.filter((i) => i.action === 'run')).toHaveLength(10);
  });

  it('re-runs only transient API errors, and only with --retry-errors', () => {
    const dir = tempDir();
    writeTrace(dir, fakeTrace({ task: taskA, arm: 'html', run: 1, tools: armTools.html, status: 'api_error', transient: true }));
    writeTrace(dir, fakeTrace({ task: taskA, arm: 'markdown', run: 1, tools: armTools.markdown, status: 'api_error', transient: false }));
    writeTrace(dir, fakeTrace({ task: taskA, arm: 'gopherhole', run: 1, tools: armTools.gopherhole, status: 'refusal' }));
    const keep = planRuns({ tasks: [taskA], runs: 1, settings: TEST_SETTINGS, tracesDir: dir, armTools });
    expect(keep.items.map((i) => i.action)).toEqual(['skip', 'skip', 'skip']);
    const retry = planRuns({ tasks: [taskA], runs: 1, settings: TEST_SETTINGS, tracesDir: dir, armTools, retryErrors: true });
    expect(retry.items.map((i) => `${i.arm}:${i.action}`)).toEqual(['html:retry', 'markdown:skip', 'gopherhole:skip']);
  });

  it('refuses to mix setups in one folder', () => {
    const dir = tempDir();
    writeTrace(dir, fakeTrace({ task: taskA, arm: 'html', run: 1, tools: armTools.html, settings: { ...TEST_SETTINGS, model: 'another-model' } }));
    writeTrace(dir, fakeTrace({ task: taskA, arm: 'markdown', run: 1, tools: armTools.html }));
    writeTrace(dir, fakeTrace({ task: { ...taskA, acceptable: [...taskA.acceptable, 'x'] }, arm: 'gopherhole', run: 1, tools: armTools.gopherhole }));
    const plan = planRuns({ tasks, runs: 1, settings: TEST_SETTINGS, tracesDir: dir, armTools });
    const text = plan.conflicts.join('\n');
    expect(text).toMatch(/recorded with model another-model/);
    expect(text).toMatch(/different markdown tool definitions/);
    expect(text).toMatch(/different definition of task/);
  });

  it('reads a trace without the prompt-caching field as a run without caching', () => {
    const dir = tempDir();
    const old = fakeTrace({ task: taskA, arm: 'html', run: 1, tools: armTools.html });
    const { promptCaching: _absent, ...settings } = old.settings;
    writeTrace(dir, { ...old, settings });
    const plain = planRuns({ tasks: [taskA], arms: ['html'], runs: 1, settings: TEST_SETTINGS, tracesDir: dir, armTools });
    expect(plain.conflicts).toEqual([]);
    const cached = planRuns({ tasks: [taskA], arms: ['html'], runs: 1, settings: { ...TEST_SETTINGS, promptCaching: true }, tracesDir: dir, armTools });
    expect(cached.conflicts.join('\n')).toMatch(/recorded without prompt caching/);
  });
});

describe('the estimate', () => {
  const sizes = (url: string, arm: ArmId) => (url.endsWith('/') ? 1000 : 2000) * (arm === 'html' ? 10 : 1);

  it('grows with the pages a run re-sends, and is larger for the bigger pages', () => {
    const one = estimateRun(taskA, armTools.markdown, sizes, TEST_SETTINGS);
    const html = estimateRun(taskA, armTools.html, sizes, TEST_SETTINGS);
    expect(html.input).toBeGreaterThan(one.input);
    expect(one.input % UPPER_FACTOR).toBe(0);
    expect(one.unknownPages).toEqual([]);
  });

  it('is capped at the per-run ceiling', () => {
    const e = estimateRun(taskA, armTools.html, () => 10_000_000, TEST_SETTINGS);
    expect(e.input).toBe(TEST_SETTINGS.inputTokenCeiling);
  });

  it('names pages of unknown size', () => {
    expect(estimateRun(taskA, armTools.html, () => null, TEST_SETTINGS).unknownPages).toEqual(taskA.route);
  });

  it('is printed with the model, the limits, the counts and the confirmation it needs', () => {
    const plan = planRuns({ tasks, runs: 3, settings: TEST_SETTINGS, tracesDir: tempDir(), armTools });
    const text = describePlan(plan, armTools, sizes, 'bench/results/traces');
    expect(text).toMatch(/Nothing has been sent to a model/);
    expect(text).toMatch(/Model: +test-model/);
    expect(text).toMatch(/Runs to execute: 18/);
    expect(text).toMatch(/Hard bound on input: 18 runs x 2,000,000/);
    for (const arm of ARMS) expect(text).toContain(arm);
  });
});
