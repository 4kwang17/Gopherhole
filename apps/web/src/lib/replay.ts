/**
 * Stepping through recorded benchmark runs. All three arms of a task share one
 * position on a timeline of tool calls:
 *
 *   position 0          nothing has happened yet
 *   position k (1..n)   the arm has made its first k tool calls
 *   position n + 1      the arm has answered (its final totals are shown)
 *
 * An arm that needs fewer tool calls finishes earlier, which is the comparison
 * the replay exists to show. The numbers are the ones recorded in the replay
 * file; nothing here estimates or invents a figure.
 */
import type { ArmId, ReplayData, ReplayRun, ReplayStep, ReplayTask } from '@gopherhole/server/api-types';

export const ARM_ORDER: readonly ArmId[] = ['html', 'markdown', 'gopherhole'];

export const ARM_LABELS: Readonly<Record<ArmId, string>> = {
  html: 'Raw HTML',
  markdown: 'Markdown reader',
  gopherhole: 'Gopherhole',
};

/** What each arm's agent could call, as the benchmark defines the arms. */
export const ARM_TOOLS: Readonly<Record<ArmId, string>> = {
  html: 'one tool that returns the page’s raw HTML',
  markdown: 'one tool that returns the whole page converted to markdown, links kept',
  gopherhole: 'the menu, read and search tools',
};

/** Last position of a task's timeline: the longest arm's tool calls, plus its answer. */
export function lastPosition(task: ReplayTask): number {
  return Math.max(...ARM_ORDER.map((arm) => task.arms[arm].representative.steps.length)) + 1;
}

export function clampPosition(task: ReplayTask, position: number): number {
  return Math.min(lastPosition(task), Math.max(0, Math.trunc(position)));
}

export interface ArmFrame {
  readonly steps: readonly ReplayStep[];
  /** The step made at this position, if the arm made one. */
  readonly latest: ReplayStep | null;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly toolCalls: number;
  readonly elapsedMs: number;
  readonly finished: boolean;
}

export function armFrame(run: ReplayRun, position: number): ArmFrame {
  const n = run.steps.length;
  const finished = position > n;
  const k = Math.min(Math.max(0, position), n);
  const steps = run.steps.slice(0, k);
  const last = steps[steps.length - 1] ?? null;
  if (finished) {
    return {
      steps,
      latest: null,
      inputTokens: run.inputTokens,
      outputTokens: run.outputTokens,
      toolCalls: run.toolCalls,
      elapsedMs: run.durationMs,
      finished: true,
    };
  }
  return {
    steps,
    latest: position === k && k > 0 ? last : null,
    inputTokens: last?.inputTokensSoFar ?? 0,
    outputTokens: last?.outputTokensSoFar ?? 0,
    toolCalls: k,
    elapsedMs: last?.atMs ?? 0,
    finished: false,
  };
}

/** The largest input-token total of a task's representative runs, for drawing all arms on one scale. */
export function inputScale(task: ReplayTask): number {
  return Math.max(1, ...ARM_ORDER.map((arm) => task.arms[arm].representative.inputTokens));
}

export function findTask(data: ReplayData, id: string | undefined): ReplayTask | null {
  return data.tasks.find((t) => t.id === id) ?? data.tasks[0] ?? null;
}

/** Returns the recorded run count for a specific arm, using `runsPerArmDetail` when present. */
export function runsForArm(data: ReplayData, arm: ArmId): number {
  return data.runsPerArmDetail?.[arm] ?? data.runsPerArm;
}

// ---------------------------------------------------------------------------
// Playback state
// ---------------------------------------------------------------------------

export interface Playback {
  readonly position: number;
  readonly playing: boolean;
}

export type PlaybackAction =
  | { readonly type: 'toggle' }
  | { readonly type: 'pause' }
  | { readonly type: 'step'; readonly delta: number }
  | { readonly type: 'start' }
  | { readonly type: 'end' }
  | { readonly type: 'tick' }
  | { readonly type: 'reset' };

export const INITIAL_PLAYBACK: Playback = { position: 0, playing: false };

export function playbackReducer(last: number, state: Playback, action: PlaybackAction): Playback {
  switch (action.type) {
    case 'toggle':
      if (state.playing) return { ...state, playing: false };
      // Play from the start again once the replay has ended.
      return { position: state.position >= last ? 0 : state.position, playing: true };
    case 'pause':
      return { ...state, playing: false };
    case 'step':
      return { position: Math.min(last, Math.max(0, state.position + action.delta)), playing: false };
    case 'start':
      return { position: 0, playing: false };
    case 'end':
      return { position: last, playing: false };
    case 'tick': {
      if (!state.playing) return state;
      const position = Math.min(last, state.position + 1);
      return { position, playing: position < last };
    }
    case 'reset':
      return INITIAL_PLAYBACK;
  }
}
