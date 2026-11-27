/**
 * Benchmark tasks: one JSON file per task in bench/tasks/.
 *
 * Demo-site tasks are generated from `demoFacts` (`npm run bench -- tasks`) and checked
 * against it every time they are loaded, so a task file and the site's ground truth can
 * never drift apart. Real-site tasks are written by hand after the answer was verified in
 * the page as the gateway fetched it; the file records where and when.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { demoFacts, type DemoFact, type SearchUse } from '@gopherhole/demo-site';
import { matchAnswer } from './answer';
import { DEMO_START_URL } from './config';

export interface DemoVerification {
  readonly kind: 'demo-fact';
  /** `id` of the entry in `demoFacts`. */
  readonly factId: string;
  /** Page whose visible text holds the answer. */
  readonly page: string;
  readonly heading?: string;
  readonly search: SearchUse;
  readonly note: string;
}

export interface RealVerification {
  readonly kind: 'fetched-page';
  /** `YYYY-MM-DD`, the day the page was fetched and the answer found in it. */
  readonly verifiedOn: string;
  /** The page holding the answer, as fetched. */
  readonly url: string;
  /** Where on the page the answer sits. */
  readonly section: string;
  /** A sentence from the page, as fetched, that contains the answer. */
  readonly evidence: string;
  readonly note?: string;
}

export interface Task {
  /** Lower-case letters, digits and hyphens; also the file name, without `.json`. */
  readonly id: string;
  readonly site: 'demo' | 'real';
  readonly question: string;
  readonly startUrl: string;
  /** The expected answer as it appears on the page. */
  readonly answer: string;
  /** Answers the checker accepts, the expected answer first. */
  readonly acceptable: readonly string[];
  /**
   * Pages a shortest route loads, start page first, for the cost estimate of the plan.
   * The model is never told the route.
   */
  readonly route: readonly string[];
  readonly verification: DemoVerification | RealVerification;
}

const ID = /^[a-z0-9][a-z0-9-]*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const pageOf = (path: string): string => `https://demo${path.split('#')[0] ?? path}`;

/** The task file for one demo fact. */
export function demoTask(fact: DemoFact): Task {
  const route = [DEMO_START_URL];
  for (const step of fact.route) {
    const page = pageOf(step.to);
    if (route[route.length - 1] !== page) route.push(page);
  }
  return {
    id: `demo-${fact.id}`,
    site: 'demo',
    question: fact.question,
    startUrl: DEMO_START_URL,
    answer: fact.answer,
    acceptable: [...fact.acceptable],
    route,
    verification: {
      kind: 'demo-fact',
      factId: fact.id,
      page: pageOf(fact.path),
      ...(fact.heading === undefined ? {} : { heading: fact.heading }),
      search: fact.search,
      note:
        'Generated from demoFacts in @gopherhole/demo-site (npm run bench -- tasks). The demo-site tests check ' +
        'that the answer is in the visible text of the page and that the route exists.',
    },
  };
}

export function taskJson(task: Task): string {
  return `${JSON.stringify(task, null, 2)}\n`;
}

/** Writes the demo task files. Returns the files written. */
export function writeDemoTasks(dir: string): string[] {
  const written: string[] = [];
  for (const fact of demoFacts) {
    const task = demoTask(fact);
    const file = join(dir, `${task.id}.json`);
    writeFileSync(file, taskJson(task));
    written.push(file);
  }
  return written;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

/** Problems with one parsed task file; empty when it is valid. */
export function validateTask(value: unknown, fileStem?: string): string[] {
  const errors: string[] = [];
  if (!isRecord(value)) return ['not a JSON object'];
  const t = value;
  if (typeof t.id !== 'string' || !ID.test(t.id)) errors.push('id must be lower-case letters, digits and hyphens');
  if (fileStem !== undefined && t.id !== fileStem) errors.push(`id "${String(t.id)}" does not match the file name "${fileStem}.json"`);
  if (t.site !== 'demo' && t.site !== 'real') errors.push('site must be "demo" or "real"');
  if (!isText(t.question)) errors.push('question must be a non-empty string');
  if (!isHttpsUrl(t.startUrl)) errors.push('startUrl must be an https URL');
  if (!isText(t.answer)) errors.push('answer must be a non-empty string');
  if (!Array.isArray(t.acceptable) || t.acceptable.length === 0 || !t.acceptable.every(isText)) {
    errors.push('acceptable must be a non-empty array of non-empty strings');
  } else if (t.acceptable[0] !== t.answer) {
    errors.push('acceptable must list the expected answer first');
  }
  if (!Array.isArray(t.route) || t.route.length === 0 || !t.route.every(isHttpsUrl)) {
    errors.push('route must be a non-empty array of https URLs');
  } else if (t.route[0] !== t.startUrl) {
    errors.push('route must start with startUrl');
  }
  const v = t.verification;
  if (!isRecord(v)) {
    errors.push('verification must be an object');
  } else if (v.kind === 'demo-fact') {
    if (t.site !== 'demo') errors.push('a demo-fact verification belongs to a demo task');
    if (!isText(v.factId)) errors.push('verification.factId must be a non-empty string');
  } else if (v.kind === 'fetched-page') {
    if (t.site !== 'real') errors.push('a fetched-page verification belongs to a real task');
    if (typeof v.verifiedOn !== 'string' || !DATE.test(v.verifiedOn)) errors.push('verification.verifiedOn must be YYYY-MM-DD');
    if (!isHttpsUrl(v.url)) errors.push('verification.url must be an https URL');
    if (!isText(v.section)) errors.push('verification.section must be a non-empty string');
    if (!isText(v.evidence)) errors.push('verification.evidence must be a non-empty string');
    else if (Array.isArray(t.acceptable) && t.acceptable.every(isText) && matchAnswer(v.evidence, t.acceptable as string[]) === null) {
      errors.push('verification.evidence does not contain an acceptable answer');
    }
  } else {
    errors.push('verification.kind must be "demo-fact" or "fetched-page"');
  }
  return errors;
}

/** Differences between a demo task file and what `demoFacts` says it must be. */
export function demoDrift(task: Task): string[] {
  if (task.verification.kind !== 'demo-fact') return [];
  const factId = task.verification.factId;
  const fact = demoFacts.find((f) => f.id === factId);
  if (fact === undefined) return [`demo fact "${factId}" no longer exists`];
  return JSON.stringify(task) === JSON.stringify(demoTask(fact))
    ? []
    : [`differs from demoFacts entry "${factId}"; regenerate with: npm run bench -- tasks`];
}

export class TaskError extends Error {}

/**
 * Loads every task in `dir`, sorted by id. Throws a TaskError listing every problem.
 * `requireEveryDemoFact` (default true) also fails when a demo fact has no task file.
 */
export function loadTasks(dir: string, options: { requireEveryDemoFact?: boolean } = {}): Task[] {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort();
  const tasks: Task[] = [];
  const problems: string[] = [];
  for (const file of files) {
    const stem = file.slice(0, -'.json'.length);
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    } catch (error) {
      problems.push(`${file}: not valid JSON (${(error as Error).message})`);
      continue;
    }
    const errors = validateTask(parsed, stem);
    if (errors.length === 0) errors.push(...demoDrift(parsed as Task));
    if (errors.length > 0) problems.push(...errors.map((e) => `${file}: ${e}`));
    else tasks.push(parsed as Task);
  }
  const ids = new Set<string>();
  for (const task of tasks) {
    if (ids.has(task.id)) problems.push(`duplicate task id ${task.id}`);
    ids.add(task.id);
  }
  if (options.requireEveryDemoFact ?? true) {
    for (const fact of demoFacts) {
      if (!ids.has(`demo-${fact.id}`)) problems.push(`demo fact "${fact.id}" has no task file; run: npm run bench -- tasks`);
    }
  }
  if (problems.length > 0) throw new TaskError(`Task files in ${dir} have problems:\n  ${problems.join('\n  ')}`);
  return tasks;
}
