import { useEffect, useMemo, useReducer, useRef, type CSSProperties, type MouseEvent } from 'react';
import type { ArmId, ReplayArm, ReplayData, ReplayTask, ReplayTotals } from '@gopherhole/server/api-types';
import type { Api } from '../api/client';
import { LoadCache, useLoad } from '../hooks/useLoad';
import { formatMs, formatNumber, formatUtc } from '../lib/format';
import { commandForKey, keyTarget } from '../lib/keys';
import {
  ARM_LABELS,
  ARM_ORDER,
  ARM_TOOLS,
  INITIAL_PLAYBACK,
  armFrame,
  findTask,
  inputScale,
  lastPosition,
  playbackReducer,
  runsForArm,
  type PlaybackAction,
} from '../lib/replay';
import { percent } from '../lib/gauge';
import type { Route } from '../lib/route';
import { hrefFor, isPlainClick } from './Header';

export const STEP_MS = 900;

const caches = new WeakMap<Api, LoadCache<ReplayData | null>>();

/** Link to a raw trace. Paths are relative to the repository root; the server serves bench/results. */
export function traceHref(traceFile: string): string {
  return `/${traceFile.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/')}`;
}

export interface ReplayProps {
  readonly api: Api;
  readonly taskId: string | undefined;
  readonly navigate: (route: Route, options?: { replace?: boolean }) => void;
  readonly goBack: () => boolean;
}

export function Replay({ api, taskId, navigate, goBack }: ReplayProps) {
  const cache = useMemo(() => {
    let c = caches.get(api);
    if (!c) {
      c = new LoadCache<ReplayData | null>(1);
      caches.set(api, c);
    }
    return c;
  }, [api]);
  const load = useLoad(cache, 'replay', (signal) => api.replay(signal));

  return (
    <section className="replay" aria-labelledby="replay-title">
      <h2 id="replay-title" className="view-title">
        Replay of recorded runs
      </h2>
      {load === null || load.state === 'loading' ? (
        <p className="quiet">Reading the recorded runs…</p>
      ) : load.state === 'failed' ? (
        <p className="error-line">
          <span className="tag tag-err">ERR</span> The recorded runs could not be loaded. {load.message}
        </p>
      ) : load.data === null || load.data.tasks.length === 0 ? (
        <NoRuns navigate={navigate} />
      ) : (
        <ReplayBody
          data={load.data}
          sample={api.mock?.sampleReplay === true}
          taskId={taskId}
          navigate={navigate}
          goBack={goBack}
        />
      )}
    </section>
  );
}

function NoRuns({ navigate }: { navigate: ReplayProps['navigate'] }) {
  const browse: Route = { view: 'browse', selector: '' };
  return (
    <div className="no-runs">
      <p className="bright">No runs are recorded yet.</p>
      <p>
        The benchmark has not been run, so there is nothing to replay and there are no results to report.
      </p>
      <p className="dim">
        When <code>npm run bench</code> writes <code>bench/results/replay.json</code>, each task appears here
        with its three arms side by side: Raw HTML, Markdown reader and Gopherhole.
      </p>
      <p>
        <a
          href={hrefFor(browse)}
          onClick={(event: MouseEvent) => {
            if (!isPlainClick(event)) return;
            event.preventDefault();
            navigate(browse);
          }}
        >
          Browse a page
        </a>{' '}
        to see the gateway’s live size estimates in the bloat gauge.
      </p>
    </div>
  );
}

function ReplayBody({
  data,
  sample,
  taskId,
  navigate,
  goBack,
}: {
  data: ReplayData;
  sample: boolean;
  taskId: string | undefined;
  navigate: ReplayProps['navigate'];
  goBack: () => boolean;
}) {
  const task = findTask(data, taskId);
  if (task === null) return <NoRuns navigate={navigate} />;
  return (
    <>
      {sample ? (
        <p className="sample-label" role="note">
          <strong>Sample data.</strong> These runs are invented for developing this view. They are not benchmark
          results.
        </p>
      ) : null}
      <dl className="replay-meta">
        <div>
          <dt>Model</dt>
          <dd>{data.model}</dd>
        </div>
        {data.ranAt !== undefined && data.ranAt !== '' ? (
          <div>
            <dt>Runs started</dt>
            <dd>{formatUtc(data.ranAt)}</dd>
          </div>
        ) : (
          <div>
            <dt>Generated</dt>
            <dd>{formatUtc(data.generatedAt)}</dd>
          </div>
        )}
        <div>
          <dt>Runs per arm</dt>
          <dd>
            {ARM_ORDER.map((arm, i) => (
              <span key={arm} className="runs-per-arm">
                {i > 0 ? <span className="runs-sep" aria-hidden="true"> · </span> : null}
                {ARM_LABELS[arm]} {formatNumber(runsForArm(data, arm))}
              </span>
            ))}
          </dd>
        </div>
      </dl>
      <p className="dim replay-intro">
        Each task ran in three arms with the same model, prompt and starting page. Below, the run closest to each
        arm’s median input tokens is replayed one tool call at a time. Token counts are those reported by the model
        API.
      </p>
      {data.tasks.length > 1 ? (
        <nav className="tasks" aria-label="Tasks">
          <ul>
            {data.tasks.map((t, i) => {
              const route: Route = { view: 'replay', task: t.id };
              return (
                <li key={t.id}>
                  <a
                    href={hrefFor(route)}
                    aria-current={t.id === task.id ? 'true' : undefined}
                    onClick={(event: MouseEvent) => {
                      if (!isPlainClick(event)) return;
                      event.preventDefault();
                      navigate(route, { replace: true });
                    }}
                  >
                    <span className="task-num">Task {String(i + 1)}</span> {t.question}
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>
      ) : null}
      <TaskReplay key={task.id} task={task} goBack={goBack} />
    </>
  );
}

function TaskReplay({ task, goBack }: { task: ReplayTask; goBack: () => boolean }) {
  const last = lastPosition(task);
  const [playback, dispatch] = useReducer(
    (state: typeof INITIAL_PLAYBACK, action: PlaybackAction) => playbackReducer(last, state, action),
    INITIAL_PLAYBACK,
  );
  const scale = inputScale(task);

  useEffect(() => {
    if (!playback.playing) return;
    const timer = setInterval(() => dispatch({ type: 'tick' }), STEP_MS);
    return () => clearInterval(timer);
  }, [playback.playing]);

  const goBackRef = useRef(goBack);
  goBackRef.current = goBack;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const command = commandForKey(event, 'replay', keyTarget(event.target));
      if (command === null) return;
      const action: PlaybackAction | null =
        command.type === 'play'
          ? { type: 'toggle' }
          : command.type === 'step'
            ? { type: 'step', delta: command.delta }
            : command.type === 'start'
              ? { type: 'start' }
              : command.type === 'end'
                ? { type: 'end' }
                : null;
      if (action !== null) {
        dispatch(action);
        event.preventDefault();
      } else if (command.type === 'back') {
        if (goBackRef.current()) event.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const position = playback.position;
  const stepText =
    position === 0 ? 'Start' : position === last ? 'All runs answered' : `Tool call ${String(position)}`;

  return (
    <div className="task">
      <h3 className="task-question">{task.question}</h3>
      <p className="dim">
        Starts at <code>{task.startUrl}</code>
      </p>
      <div className="transport" role="group" aria-label="Replay controls">
        <button type="button" className="btn" onClick={() => dispatch({ type: 'start' })} disabled={position === 0}>
          First
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => dispatch({ type: 'step', delta: -1 })}
          disabled={position === 0}
        >
          Step back
        </button>
        <button type="button" className="btn btn-primary" aria-pressed={playback.playing} onClick={() => dispatch({ type: 'toggle' })}>
          {playback.playing ? 'Pause' : position >= last ? 'Replay again' : 'Play'}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => dispatch({ type: 'step', delta: 1 })}
          disabled={position >= last}
        >
          Step
        </button>
        <button type="button" className="btn" onClick={() => dispatch({ type: 'end' })} disabled={position >= last}>
          Last
        </button>
        <span className="position" aria-live={playback.playing ? 'off' : 'polite'}>
          {stepText} <span className="dim">({String(position)} of {String(last)})</span>
        </span>
      </div>
      <div className="arms">
        {ARM_ORDER.map((arm) => (
          <ArmColumn key={arm} arm={arm} data={task.arms[arm]} position={position} scale={scale} />
        ))}
      </div>
      <Summary task={task} />
    </div>
  );
}

function ArmColumn({ arm, data, position, scale }: { arm: ArmId; data: ReplayArm; position: number; scale: number }) {
  const run = data.representative;
  const frame = armFrame(run, position);
  const titleId = `arm-${arm}`;
  return (
    <section className={`arm arm-${arm}`} aria-labelledby={titleId}>
      <h4 id={titleId} className="panel-title">
        {ARM_LABELS[arm]}
      </h4>
      <p className="dim arm-tools">{ARM_TOOLS[arm]}</p>
      <dl className="counters">
        <div>
          <dt>Input tokens</dt>
          <dd className="big">{formatNumber(frame.inputTokens)}</dd>
        </div>
        <div>
          <dt>Output tokens</dt>
          <dd>{formatNumber(frame.outputTokens)}</dd>
        </div>
        <div>
          <dt>Tool calls</dt>
          <dd>{formatNumber(frame.toolCalls)}</dd>
        </div>
        <div>
          <dt>Time</dt>
          <dd>{formatMs(frame.elapsedMs)}</dd>
        </div>
      </dl>
      <div className="bar bar-run" aria-hidden="true">
        <span className="seg seg-content" style={{ '--share': percent(frame.inputTokens / scale) } as CSSProperties} />
      </div>
      <ol className="steps" aria-label={`${ARM_LABELS[arm]} tool calls`}>
        {frame.steps.map((step, i) => {
          const before = i === 0 ? 0 : (frame.steps[i - 1]?.inputTokensSoFar ?? 0);
          return (
            <li key={i} data-latest={step === frame.latest ? '' : undefined}>
              <span className="step-tool">{step.tool}</span> <span className="step-input">{step.input}</span>
              <span className="step-cost dim">+{formatNumber(step.inputTokensSoFar - before)} input tokens</span>
            </li>
          );
        })}
      </ol>
      {frame.finished ? (
        <div className="answer">
          <p>
            <span className="dim">Answer</span> {run.answer}
          </p>
          <p className={run.correct ? 'verdict' : 'verdict verdict-wrong'}>
            {run.correct ? '[ok] Correct' : '[x] Incorrect'}
          </p>
        </div>
      ) : (
        <p className="dim waiting">{position === 0 ? 'Waiting to start.' : 'Working…'}</p>
      )}
      <p className="trace">
        <a href={traceHref(run.traceFile)} target="_blank" rel="noopener noreferrer">
          Trace file<span className="sr-only"> for {ARM_LABELS[arm]} (opens in a new tab)</span>
        </a>{' '}
        <code className="dim">{run.traceFile}</code>
      </p>
    </section>
  );
}

function range(data: ReplayArm, key: keyof ReplayTotals, format: (n: number) => string = formatNumber) {
  return (
    <>
      {format(data.median[key])}
      <span className="range">
        {format(data.min[key])} to {format(data.max[key])}
      </span>
    </>
  );
}

function Summary({ task }: { task: ReplayTask }) {
  const maxRuns = Math.max(...ARM_ORDER.map((arm) => task.arms[arm].runs));
  const allSame = ARM_ORDER.every((arm) => task.arms[arm].runs === maxRuns);
  const caption = allSame
    ? `All ${formatNumber(maxRuns)} runs per arm for this task: the median, with the lowest and highest value below it.`
    : `Runs per arm for this task (${ARM_ORDER.map((arm) => `${ARM_LABELS[arm]}: ${formatNumber(task.arms[arm].runs)}`).join(', ')}): the median, with the lowest and highest value below it.`;
  return (
    <div className="summary">
      <p className="summary-caption" id="summary-caption">
        {caption}
      </p>
      <div className="summary-wrap" tabIndex={0} role="region" aria-labelledby="summary-caption">
        <table className="summary-table" aria-labelledby="summary-caption">
          <thead>
            <tr>
              <th scope="col">Arm</th>
              <th scope="col">Correct runs</th>
              <th scope="col">Input tokens</th>
              <th scope="col">Output tokens</th>
              <th scope="col">Tool calls</th>
              <th scope="col">Time</th>
            </tr>
          </thead>
          <tbody>
            {ARM_ORDER.map((arm) => {
              const a = task.arms[arm];
              return (
                <tr key={arm}>
                  <th scope="row">{ARM_LABELS[arm]}</th>
                  <td>
                    {formatNumber(a.correctRuns)} of {formatNumber(a.runs)}
                  </td>
                  <td>{range(a, 'inputTokens')}</td>
                  <td>{range(a, 'outputTokens')}</td>
                  <td>{range(a, 'toolCalls')}</td>
                  <td>{range(a, 'durationMs', formatMs)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
