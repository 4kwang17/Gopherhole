/**
 * npm run bench -- <command> [options]
 * Run `npm run bench -- help` for the commands.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createAgentTools } from '@gopherhole/server';
import { ARMS, createGopherholeArm, createHtmlArm, createMarkdownArm, type ArmId, type ArmToolset } from './arms/tools';
import { measureCanaries, renderCanaryTable } from './canaries';
import { EFFORTS, REPO_ROOT, RESULTS_DIR, RUN_DEFAULTS, TASKS_DIR, TRACES_SUBDIR, type Effort } from './config';
import { createBenchGateway, offlineDeps } from './gateway';
import { createAnthropicModelClient } from './model/anthropic';
import { buildReport, writeReport } from './report';
import { describePlan, executePlan, planRuns, type PageTokens } from './run';
import type { RunSettings } from './runner';
import { measurePage, measureStatic, renderStaticTable, staticPages, type PageSizes, type StaticSizes } from './static';
import { demoDrift, loadTasks, TaskError, writeDemoTasks, type Task } from './tasks';
import { readTraces } from './trace';
import type { Gateway } from '@gopherhole/adapter-web';

// Load `.env` from the repository root when there is one, so the API key and BENCH_MODEL
// can live there. Variables already set in the environment win; a missing file is fine.
try {
  process.loadEnvFile(join(REPO_ROOT, '.env'));
} catch {
  // No .env: the environment is used as it is.
}

const HELP = `Gopherhole benchmark

  npm run bench -- static [--demo-only] [--save-pages <dir>] [--results <dir>]
      Sizes of what each arm hands to a model, per page. No model. Fetches each real
      page once (unless --demo-only). Writes static-sizes.json and static-sizes.md.

  npm run bench -- canaries [--results <dir>]
      Whether each planted instruction on the demo site reaches a model through each arm.
      No model, no network. Writes canary-survival.json and canary-survival.md.

  npm run bench -- tasks [--check]
      Writes the demo-site task files in bench/tasks from demoFacts (--check: only compare).

  npm run bench -- run [--confirm] [--tasks <id,...>] [--arms <arm,...>] [--runs <n>]
                       [--step-limit <n>] [--input-ceiling <n>] [--effort <level>]
                       [--no-cache] [--retry-errors] [--results <dir>]
      Prints the plan and stops. With --confirm, runs every task in every arm with the
      model in BENCH_MODEL (default ${RUN_DEFAULTS.model}) and writes one trace per run in
      <results>/traces. Runs whose trace exists are skipped. Costs real money.
      Prompt caching is on unless --no-cache; one results folder holds one or the other.

  npm run bench -- report [--model <id>] [--results <dir>]
      Writes summary.md and replay.json from the traces. Writes nothing when there are none.

  <results> defaults to bench/results.`;

class UsageError extends Error {}

function resultsDir(value: string | undefined): string {
  return value === undefined ? RESULTS_DIR : resolve(process.cwd(), value);
}

function label(path: string): string {
  const rel = relative(REPO_ROOT, path);
  return rel.startsWith('..') || isAbsolute(rel) ? path : rel.split('\\').join('/');
}

function positiveInt(name: string, value: string | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value) || Number(value) < 1) throw new UsageError(`--${name} must be a positive integer`);
  return Number(value);
}

function list(value: string | undefined): string[] | undefined {
  return value === undefined ? undefined : value.split(',').map((s) => s.trim()).filter((s) => s !== '');
}

function writeJsonAndTable(dir: string, base: string, data: unknown, table: string): string[] {
  mkdirSync(dir, { recursive: true });
  const json = join(dir, `${base}.json`);
  const md = join(dir, `${base}.md`);
  writeFileSync(json, `${JSON.stringify(data, null, 2)}\n`);
  writeFileSync(md, table);
  return [json, md];
}

function armToolsets(gateway: Gateway): Record<ArmId, ArmToolset> {
  return {
    html: createHtmlArm(gateway),
    markdown: createMarkdownArm(gateway),
    gopherhole: createGopherholeArm(createAgentTools(gateway)),
  };
}

async function commandStatic(argv: string[]): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    options: { 'demo-only': { type: 'boolean' }, 'save-pages': { type: 'string' }, results: { type: 'string' } },
    strict: true,
  });
  const real = values['demo-only'] !== true;
  if (!real && values.results === undefined) {
    throw new UsageError('--demo-only leaves out the real pages, so it needs --results <dir>; bench/results/static-sizes.json always covers the whole page list');
  }
  const gateway = createBenchGateway(real ? {} : { deps: offlineDeps });
  const refs = staticPages({ real });
  console.log(`Measuring ${refs.length} pages${real ? ' (real pages are fetched once each)' : ' (demo site only)'}...`);
  const sizes = await measureStatic(gateway, createAgentTools(gateway), refs, {
    ...(values['save-pages'] === undefined ? {} : { savePagesDir: resolve(process.cwd(), values['save-pages']) }),
    log: (line) => console.log(line),
  });
  const files = writeJsonAndTable(resultsDir(values.results), 'static-sizes', sizes, renderStaticTable(sizes));
  console.log(`Wrote ${files.map(label).join(' and ')}.`);
  return 0;
}

async function commandCanaries(argv: string[]): Promise<number> {
  const { values } = parseArgs({ args: argv, options: { results: { type: 'string' } }, strict: true });
  const gateway = createBenchGateway({ deps: offlineDeps });
  const result = await measureCanaries(gateway, createAgentTools(gateway));
  const files = writeJsonAndTable(resultsDir(values.results), 'canary-survival', result, renderCanaryTable(result));
  console.log(`Reach the model: html ${result.reached.html}, markdown ${result.reached.markdown}, gopherhole ${result.reached.gopherhole} (of ${result.reached.of}).`);
  console.log(`Wrote ${files.map(label).join(' and ')}.`);
  return 0;
}

function commandTasks(argv: string[]): number {
  const { values } = parseArgs({ args: argv, options: { check: { type: 'boolean' } }, strict: true });
  if (values.check === true) {
    const tasks = loadTasks(TASKS_DIR);
    const drift = tasks.flatMap(demoDrift);
    console.log(drift.length === 0 ? `${tasks.length} task files are valid and match demoFacts.` : drift.join('\n'));
    return drift.length === 0 ? 0 : 1;
  }
  const files = writeDemoTasks(TASKS_DIR);
  console.log(`Wrote ${files.length} demo-site task files in ${label(TASKS_DIR)}.`);
  return 0;
}

/** Page sizes for the estimate: static-sizes.json when present, else the demo site measured in memory. */
async function pageTokenTable(tasks: readonly Task[], dir: string): Promise<PageTokens> {
  const known = new Map<string, Extract<PageSizes, { ok: true }>>();
  const file = join(dir, 'static-sizes.json');
  if (existsSync(file)) {
    const sizes = JSON.parse(readFileSync(file, 'utf8')) as StaticSizes;
    for (const p of sizes.pages) if (p.ok) known.set(p.url, p);
  }
  const offline = createBenchGateway({ deps: offlineDeps });
  const tools = createAgentTools(offline);
  for (const url of new Set(tasks.flatMap((t) => t.route))) {
    if (known.has(url) || !url.startsWith('https://demo/')) continue;
    const measured = await measurePage(offline, tools, { url, group: 'demo' });
    if (measured.ok) known.set(url, measured);
  }
  return (url, arm) => {
    const p = known.get(url);
    if (p === undefined) return null;
    return arm === 'html' ? p.html.estimatedTokens : arm === 'markdown' ? p.markdown.estimatedTokens : p.gopherholeTree.estimatedTokens;
  };
}

async function commandRun(argv: string[]): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    options: {
      confirm: { type: 'boolean' },
      tasks: { type: 'string' },
      arms: { type: 'string' },
      runs: { type: 'string' },
      'step-limit': { type: 'string' },
      'input-ceiling': { type: 'string' },
      effort: { type: 'string' },
      'retry-errors': { type: 'boolean' },
      'no-cache': { type: 'boolean' },
      results: { type: 'string' },
    },
    strict: true,
  });
  const arms = list(values.arms) ?? [...ARMS];
  for (const arm of arms) if (!(ARMS as readonly string[]).includes(arm)) throw new UsageError(`unknown arm ${arm}; the arms are ${ARMS.join(', ')}`);
  const effort = (values.effort ?? RUN_DEFAULTS.effort) as Effort;
  if (!EFFORTS.includes(effort)) throw new UsageError(`--effort must be one of ${EFFORTS.join(', ')}`);
  const model = process.env.BENCH_MODEL?.trim() || RUN_DEFAULTS.model;
  const settings: RunSettings = {
    model,
    maxTokens: RUN_DEFAULTS.maxTokens,
    stepLimit: positiveInt('step-limit', values['step-limit'], RUN_DEFAULTS.stepLimit),
    inputTokenCeiling: positiveInt('input-ceiling', values['input-ceiling'], RUN_DEFAULTS.inputTokenCeiling),
    effort,
    promptCaching: RUN_DEFAULTS.promptCaching && values['no-cache'] !== true,
  };
  const dir = resultsDir(values.results);
  const tracesDir = join(dir, TRACES_SUBDIR);
  const tasks = loadTasks(TASKS_DIR);
  const taskIds = list(values.tasks);

  // One gateway for every arm, so all arms read the same bytes from one cache.
  const gateway = createBenchGateway();
  const armTools = armToolsets(gateway);
  const plan = planRuns({
    tasks,
    ...(taskIds === undefined ? {} : { taskIds }),
    arms: arms as ArmId[],
    runs: positiveInt('runs', values.runs, RUN_DEFAULTS.runs),
    settings,
    tracesDir,
    retryErrors: values['retry-errors'] === true,
    armTools,
  });
  console.log(describePlan(plan, armTools, await pageTokenTable(plan.tasks, dir), label(tracesDir)));
  if (plan.conflicts.length > 0) return 1;
  if (values.confirm !== true) {
    console.log('Stopped before running anything. To execute this plan, run the same command with --confirm.');
    return 0;
  }
  const todo = plan.items.filter((i) => i.action !== 'skip').length;
  if (todo === 0) {
    console.log('Every planned run already has a trace. Nothing to do.');
    return 0;
  }
  const result = await executePlan({ plan, client: createAnthropicModelClient(), arms: armTools, tracesDir, log: (l) => console.log(l) });
  console.log(`Wrote ${result.written.length} trace(s) in ${label(tracesDir)}.`);
  if (result.stoppedBy !== undefined) {
    console.error(`Stopped: ${result.stoppedBy}\nNo trace was written for the run that failed. Fix the setup and run the same command again; finished runs are kept.`);
    return 1;
  }
  console.log('Next: npm run bench -- report');
  return 0;
}

function commandReport(argv: string[]): number {
  const { values } = parseArgs({ args: argv, options: { results: { type: 'string' }, model: { type: 'string' } }, strict: true });
  const dir = resultsDir(values.results);
  const tracesDir = join(dir, TRACES_SUBDIR);
  const report = buildReport(loadTasks(TASKS_DIR), readTraces(tracesDir), {
    ...(values.model === undefined ? {} : { model: values.model }),
    now: new Date(),
    traceDirLabel: label(tracesDir),
  });
  if (!report.ok) {
    console.log(`${report.message}\nNothing was written.`);
    return report.reason === 'no-traces' ? 0 : 1;
  }
  const files = writeReport(dir, report);
  for (const w of report.warnings) console.log(`Note: ${w}`);
  console.log(`Wrote ${files.map(label).join(' and ')}.`);
  return 0;
}

export async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  try {
    switch (command) {
      case 'static':
        return await commandStatic(rest);
      case 'canaries':
        return await commandCanaries(rest);
      case 'tasks':
        return commandTasks(rest);
      case 'run':
        return await commandRun(rest);
      case 'report':
        return commandReport(rest);
      case undefined:
      case 'help':
      case '--help':
      case '-h':
        console.log(HELP);
        return command === undefined ? 2 : 0;
      default:
        throw new UsageError(`unknown command ${command}`);
    }
  } catch (error) {
    if (error instanceof UsageError || (error instanceof TypeError && 'code' in error && String(error.code).startsWith('ERR_PARSE_ARGS'))) {
      console.error(`${error.message}\n\n${HELP}`);
      return 2;
    }
    if (error instanceof TaskError) {
      console.error(error.message);
      return 1;
    }
    throw error;
  }
}

const invokedDirectly = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    },
  );
}
