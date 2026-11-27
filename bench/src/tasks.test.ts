import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { demoFacts } from '@gopherhole/demo-site';
import { DEFAULT_ALLOWED_HOSTS, parseAllowedHosts } from '@gopherhole/server';
import { afterEach, describe, expect, it } from 'vitest';
import { DEMO_START_URL, REAL_PAGES, REAL_SITES, TASKS_DIR } from './config';
import { demoDrift, demoTask, loadTasks, taskJson, TaskError, validateTask, writeDemoTasks, type Task } from './tasks';

const temps: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'bench-tasks-'));
  temps.push(dir);
  return dir;
}
afterEach(() => {
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
});

const realTask = (over: Partial<Task> = {}): Task => ({
  id: 'real-example',
  site: 'real',
  question: 'What is the default port?',
  startUrl: 'https://www.rfc-editor.org/rfc/rfc1436.html',
  answer: '70',
  acceptable: ['70'],
  route: ['https://www.rfc-editor.org/rfc/rfc1436.html'],
  verification: {
    kind: 'fetched-page',
    verifiedOn: '2026-11-28',
    url: 'https://www.rfc-editor.org/rfc/rfc1436.html',
    section: 'Section 2',
    evidence: 'listens on port 70',
  },
  ...over,
});

describe('the task files in bench/tasks', () => {
  const tasks = loadTasks(TASKS_DIR);

  it('load without problems and cover every demo fact', () => {
    for (const fact of demoFacts) expect(tasks.map((t) => t.id)).toContain(`demo-${fact.id}`);
  });

  it('are exactly what demoFacts generates for the demo site', () => {
    for (const task of tasks.filter((t) => t.site === 'demo')) {
      expect(demoDrift(task), task.id).toEqual([]);
      expect(readFileSync(join(TASKS_DIR, `${task.id}.json`), 'utf8')).toBe(taskJson(task));
    }
  });

  it('record, for every real-site task, where and when its answer was verified, on a page static measures', () => {
    for (const task of tasks.filter((t) => t.site === 'real')) {
      expect(task.verification.kind, task.id).toBe('fetched-page');
      if (task.verification.kind !== 'fetched-page') continue;
      expect(task.verification.verifiedOn, task.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      for (const page of task.route) expect(REAL_PAGES, `${task.id}: ${page}`).toContain(page);
      expect(REAL_SITES.map((s) => s.host)).toContain(new URL(task.startUrl).hostname);
    }
  });

  it('start the demo tasks at the demo home page without telling the route', () => {
    for (const task of tasks.filter((t) => t.site === 'demo')) {
      expect(task.startUrl).toBe(DEMO_START_URL);
      expect(task.question).not.toMatch(/https?:\/\//);
    }
  });
});

describe('demoTask', () => {
  it('lists each page of the route once, start first, without fragments', () => {
    const fact = demoFacts.find((f) => f.id === 'replay-ground-capacity');
    expect(fact).toBeDefined();
    if (!fact) return;
    expect(demoTask(fact).route).toEqual(['https://demo/', 'https://demo/sport', 'https://demo/sport/rovers-cup-replay', 'https://demo/guide']);
  });

  it('keeps the search URL for search routes', () => {
    const fact = demoFacts.find((f) => f.id === 'pier-storm-coxswain');
    if (!fact) throw new Error('missing fact');
    expect(demoTask(fact).route).toContain('https://demo/search?sort=relevance&q=pier');
  });
});

describe('validateTask', () => {
  it('accepts a well-formed real task', () => {
    expect(validateTask(realTask(), 'real-example')).toEqual([]);
  });

  it('finds the problems', () => {
    expect(validateTask(realTask({ id: 'Bad_Id' }))).toContain('id must be lower-case letters, digits and hyphens');
    expect(validateTask(realTask(), 'other-name').join()).toMatch(/does not match the file name/);
    expect(validateTask(realTask({ acceptable: ['seventy', '70'] })).join()).toMatch(/expected answer first/);
    expect(validateTask(realTask({ route: ['https://elsewhere.org/'] })).join()).toMatch(/route must start with startUrl/);
    expect(validateTask(realTask({ startUrl: 'http://insecure.org/' })).join()).toMatch(/startUrl/);
    const noEvidence = realTask({ verification: { kind: 'fetched-page', verifiedOn: '2026-11-28', url: 'https://x.org/', section: 's', evidence: 'nothing here' } });
    expect(validateTask(noEvidence).join()).toMatch(/evidence does not contain an acceptable answer/);
    const noDate = realTask({ verification: { kind: 'fetched-page', verifiedOn: 'today', url: 'https://x.org/', section: 's', evidence: 'port 70' } });
    expect(validateTask(noDate).join()).toMatch(/verifiedOn/);
    expect(validateTask('nope')).toEqual(['not a JSON object']);
  });
});

describe('loadTasks', () => {
  it('fails, naming the file, when a demo task drifts from demoFacts', () => {
    const dir = tempDir();
    writeDemoTasks(dir);
    const file = join(dir, 'demo-wettest-month.json');
    const edited = JSON.parse(readFileSync(file, 'utf8')) as Task;
    writeFileSync(file, taskJson({ ...edited, acceptable: [...edited.acceptable, 'December'] }));
    expect(() => loadTasks(dir)).toThrow(TaskError);
    expect(() => loadTasks(dir)).toThrow(/demo-wettest-month\.json: differs from demoFacts/);
  });

  it('fails when a demo fact has no task file, unless told a subset is fine', () => {
    const dir = tempDir();
    const fact = demoFacts[0];
    if (!fact) throw new Error('no facts');
    writeFileSync(join(dir, `demo-${fact.id}.json`), taskJson(demoTask(fact)));
    expect(() => loadTasks(dir)).toThrow(/has no task file/);
    expect(loadTasks(dir, { requireEveryDemoFact: false }).map((t) => t.id)).toEqual([`demo-${fact.id}`]);
  });

  it('reports invalid JSON', () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'broken.json'), '{');
    expect(() => loadTasks(dir, { requireEveryDemoFact: false })).toThrow(/broken\.json: not valid JSON/);
  });
});

describe('the remote allowlist', () => {
  it('matches the default allowlist of the server', () => {
    const errors: string[] = [];
    const fromServer = parseAllowedHosts(DEFAULT_ALLOWED_HOSTS, errors).map((s) => ({
      host: s.host,
      startPath: s.startPath ?? '/',
    }));
    expect(errors).toEqual([]);
    expect(fromServer.length).toBeGreaterThan(0);
    expect(REAL_SITES.map((s) => ({ host: s.host, startPath: s.startPath ?? '/' }))).toEqual(fromServer);
  });

  it('covers every real page static measures', () => {
    for (const url of REAL_PAGES) expect(REAL_SITES.map((s) => s.host)).toContain(new URL(url).hostname);
  });
});
