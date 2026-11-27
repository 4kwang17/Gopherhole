import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { demoFacts } from '@gopherhole/demo-site';
import { afterEach, describe, expect, it } from 'vitest';
import { createHtmlArm } from './arms/tools';
import { createBenchGateway, offlineDeps } from './gateway';
import { demoTask } from './tasks';
import { fakeTrace } from './testing/traces';
import { parseTraceFileName, readTraces, setAsideTrace, traceFileName, validateTrace, writeTrace } from './trace';

const temps: string[] = [];
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), 'bench-traces-'));
  temps.push(d);
  return d;
};
afterEach(() => {
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
});

const task = demoTask(demoFacts[0] as (typeof demoFacts)[number]);
const html = createHtmlArm(createBenchGateway({ deps: offlineDeps }));

describe('trace file names', () => {
  it('round-trip task, arm and run', () => {
    const name = traceFileName('demo-wettest-month', 'gopherhole', 3);
    expect(name).toBe('demo-wettest-month.gopherhole.3.json');
    expect(parseTraceFileName(name)).toEqual({ taskId: 'demo-wettest-month', arm: 'gopherhole', run: 3 });
  });

  it('refuse anything else', () => {
    expect(parseTraceFileName('demo.x.1.json')).toBeNull();
    expect(parseTraceFileName('demo.html.0.json')).toBeNull();
    expect(parseTraceFileName('Demo.html.1.json')).toBeNull();
    expect(() => traceFileName('a.b', 'html', 1)).toThrow(RangeError);
    expect(() => traceFileName('a', 'html', 0)).toThrow(RangeError);
  });
});

describe('writeTrace and readTraces', () => {
  it('write atomically and read back what was written', () => {
    const dir = tempDir();
    const trace = fakeTrace({ task, arm: 'html', run: 1, tools: html });
    const file = writeTrace(dir, trace);
    expect(readdirSync(dir)).toEqual(['demo-bridge-repair-firm.html.1.json']);
    expect(existsSync(`${file}.partial`)).toBe(false);
    const set = readTraces(dir);
    expect(set.problems).toEqual([]);
    expect(set.traces).toEqual([{ file: 'demo-bridge-repair-firm.html.1.json', trace }]);
  });

  it('report files that cannot be used instead of skipping them silently', () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'demo-x.html.1.json'), '{ not json');
    writeFileSync(join(dir, 'stray.json'), '{}');
    const wrongName = fakeTrace({ task, arm: 'html', run: 2, tools: html });
    writeFileSync(join(dir, 'demo-bridge-repair-firm.html.1.json'), JSON.stringify(wrongName));
    writeFileSync(join(dir, 'notes.txt'), 'ignored');
    const set = readTraces(dir);
    expect(set.traces).toEqual([]);
    expect(set.problems.join('\n')).toMatch(/demo-x\.html\.1\.json: not valid JSON/);
    expect(set.problems.join('\n')).toMatch(/stray\.json: not a trace file name/);
    expect(set.problems.join('\n')).toMatch(/do not match the file name/);
  });

  it('give nothing for a folder that does not exist', () => {
    expect(readTraces(join(tempDir(), 'missing'))).toEqual({ traces: [], problems: [], replaced: 0 });
  });

  it('count traces set aside for a re-run, and leave them out', () => {
    const dir = tempDir();
    writeTrace(dir, fakeTrace({ task, arm: 'html', run: 1, tools: html, status: 'api_error' }));
    const moved = setAsideTrace(dir, task.id, 'html', 1, '20261128000000');
    expect(moved).toMatch(/replaced[\\/]demo-bridge-repair-firm\.html\.1\.20261128000000\.json$/);
    const set = readTraces(dir);
    expect(set.traces).toEqual([]);
    expect(set.replaced).toBe(1);
  });
});

describe('validateTrace', () => {
  it('accepts a complete trace', () => {
    const trace = fakeTrace({ task, arm: 'html', run: 1, tools: html });
    expect(validateTrace(trace, 'demo-bridge-repair-firm.html.1.json')).toEqual([]);
  });

  it('catches totals that do not add up', () => {
    const trace = fakeTrace({ task, arm: 'html', run: 1, tools: html });
    const broken = { ...trace, totals: { ...trace.totals, inputTokens: trace.totals.inputTokens + 1 } };
    expect(validateTrace(broken)).toContain('totals.inputTokens is not the sum of the requests');
  });

  it('catches missing fields', () => {
    const dir = tempDir();
    mkdirSync(dir, { recursive: true });
    expect(validateTrace({ schema: 'other' }).length).toBeGreaterThan(3);
    expect(validateTrace([])).toEqual(['not a JSON object']);
  });
});
