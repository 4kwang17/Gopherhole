import { describe, expect, it } from 'vitest';
import type { ReplayRun, ReplayTask } from '@gopherhole/server/api-types';
import { SAMPLE_REPLAY } from '../mock/sample-replay';
import { armFrame, clampPosition, findTask, inputScale, lastPosition, playbackReducer, runsForArm, type Playback } from './replay';

const run: ReplayRun = {
  inputTokens: 5000,
  outputTokens: 300,
  toolCalls: 2,
  durationMs: 4000,
  traceFile: 'bench/results/t.json',
  answer: '42',
  correct: true,
  steps: [
    { atMs: 1000, tool: 'menu', input: 'demo', inputTokensSoFar: 1500, outputTokensSoFar: 100 },
    { atMs: 2500, tool: 'read', input: 'demo#n1', inputTokensSoFar: 3200, outputTokensSoFar: 200 },
  ],
};

describe('armFrame', () => {
  it('shows nothing before the first tool call', () => {
    expect(armFrame(run, 0)).toMatchObject({ steps: [], inputTokens: 0, outputTokens: 0, toolCalls: 0, finished: false });
  });

  it('shows the running totals the API reported after each step', () => {
    const frame = armFrame(run, 1);
    expect(frame.steps).toHaveLength(1);
    expect(frame.latest?.tool).toBe('menu');
    expect(frame).toMatchObject({ inputTokens: 1500, outputTokens: 100, toolCalls: 1, elapsedMs: 1000 });
  });

  it('shows the final totals and the answer after the last step', () => {
    expect(armFrame(run, 3)).toMatchObject({ inputTokens: 5000, outputTokens: 300, toolCalls: 2, finished: true, latest: null });
  });

  it('keeps a finished arm finished while longer arms continue', () => {
    expect(armFrame(run, 10)).toEqual(armFrame(run, 3));
  });

  it('never decreases the running counters as the position advances', () => {
    for (const task of SAMPLE_REPLAY.tasks) {
      for (const arm of ['html', 'markdown', 'gopherhole'] as const) {
        let previous = -1;
        for (let p = 0; p <= lastPosition(task); p++) {
          const tokens = armFrame(task.arms[arm].representative, p).inputTokens;
          expect(tokens).toBeGreaterThanOrEqual(previous);
          previous = tokens;
        }
      }
    }
  });
});

describe('timeline', () => {
  const task = SAMPLE_REPLAY.tasks[1] as ReplayTask;

  it('ends one step after the longest arm', () => {
    expect(lastPosition(task)).toBe(4);
    expect(clampPosition(task, 99)).toBe(4);
    expect(clampPosition(task, -3)).toBe(0);
  });

  it('scales all arms against the largest input total', () => {
    expect(inputScale(task)).toBe(task.arms.html.representative.inputTokens);
  });
});

describe('runsForArm', () => {
  it('uses runsPerArmDetail when present', () => {
    expect(runsForArm(SAMPLE_REPLAY, 'html')).toBe(1);
    expect(runsForArm(SAMPLE_REPLAY, 'markdown')).toBe(3);
    expect(runsForArm(SAMPLE_REPLAY, 'gopherhole')).toBe(3);
  });

  it('falls back to runsPerArm when runsPerArmDetail is absent', () => {
    const { runsPerArmDetail: _detail, ...withoutDetail } = SAMPLE_REPLAY;
    expect(runsForArm(withoutDetail, 'html')).toBe(SAMPLE_REPLAY.runsPerArm);
    expect(runsForArm(withoutDetail, 'gopherhole')).toBe(SAMPLE_REPLAY.runsPerArm);
  });
});

describe('findTask', () => {
  it('returns the first task when id is undefined', () => {
    expect(findTask(SAMPLE_REPLAY, undefined)?.id).toBe(SAMPLE_REPLAY.tasks[0]?.id);
  });

  it('returns null when the data has no tasks', () => {
    expect(findTask({ ...SAMPLE_REPLAY, tasks: [] }, undefined)).toBeNull();
  });
});

describe('playbackReducer', () => {
  const last = 3;
  const at = (position: number, playing = false): Playback => ({ position, playing });

  it('plays to the end and stops', () => {
    let state = playbackReducer(last, at(0), { type: 'toggle' });
    expect(state).toEqual(at(0, true));
    state = playbackReducer(last, state, { type: 'tick' });
    state = playbackReducer(last, state, { type: 'tick' });
    state = playbackReducer(last, state, { type: 'tick' });
    expect(state).toEqual(at(3, false));
    expect(playbackReducer(last, state, { type: 'tick' })).toEqual(at(3, false));
  });

  it('replays from the start once ended', () => {
    expect(playbackReducer(last, at(3), { type: 'toggle' })).toEqual(at(0, true));
  });

  it('pauses when stepping and clamps steps', () => {
    expect(playbackReducer(last, at(1, true), { type: 'step', delta: 1 })).toEqual(at(2, false));
    expect(playbackReducer(last, at(0), { type: 'step', delta: -1 })).toEqual(at(0, false));
    expect(playbackReducer(last, at(3), { type: 'step', delta: 1 })).toEqual(at(3, false));
    expect(playbackReducer(last, at(2, true), { type: 'end' })).toEqual(at(3, false));
    expect(playbackReducer(last, at(2, true), { type: 'start' })).toEqual(at(0, false));
  });
});
