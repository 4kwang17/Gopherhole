# Design: report-run-counts

## Problem

Two outputs mislead readers because they assume uniform run counts across arms:

1. `bench/results/summary.md` — the comparison bullets compare raw `correctRuns` counts (e.g. "more correct runs on 20 tasks, fewer on 0"), so an arm with 3 runs always looks better than one with 1 run even if both are 100% correct.
2. The Replay view header shows `runsPerArm: 3` even though the raw HTML arm ran once.

## Changes

### `packages/server/src/api-types.ts`

Add an optional `runsPerArmDetail` field to `ReplayData`:

```ts
runsPerArmDetail?: Readonly<Record<ArmId, number>>;
```

`runsPerArm` stays and keeps its existing meaning (the maximum over all arms, used as a fallback). Old replay files without the new field continue to work; the web client falls back to `runsPerArm` for every arm when `runsPerArmDetail` is absent.

### `bench/src/report.ts`

**Comparison wording** (`vs` function): replace the `correctRuns > / < / =` comparison with a share comparison. Two arms are "more correct" when `correctA/runsA > correctB/runsB`, "less correct" when the inverse, equal otherwise. Render the arms as `"X/Y (arm-label)"` in the sentence.

New bullet format:
```
- Gopherhole against Markdown reader: fewer median input tokens on N task(s), more on M, equal on K;
  Gopherhole correct on N/3 task(s), Markdown reader on N/1; equal on K.
```

**Per-arm run counts near the top**: replace the existing "Runs per arm" bullet that uses `minRuns`/`maxRuns` with individual counts per arm derived from summing completed tasks:

```
- **Runs per arm:** Raw HTML: 1 run per task, Markdown reader: 3 runs per task, Gopherhole: 3 runs per task.
```
(Uses the mode/max per arm across complete tasks, since all tasks in an arm should have the same count.)

**`ReplayData` output**: populate `runsPerArmDetail` from the per-arm run counts.

### `apps/web/src/components/Replay.tsx` and `apps/web/src/lib/replay.ts`

Replace the single `<dt>Runs per arm</dt><dd>{runsPerArm}</dd>` with per-arm rows using `runsPerArmDetail` when present, falling back to `runsPerArm` for all arms.

Helper in `replay.ts`:
```ts
export function runsForArm(data: ReplayData, arm: ArmId): number {
  return data.runsPerArmDetail?.[arm] ?? data.runsPerArm;
}
```

The `Summary` component already shows per-arm `a.runs` in the table, so no change needed there.

The `TaskReplay` component passes `runsPerArm` only to `Summary`; we can remove that prop and read directly from task arms.

## Affected packages

- `packages/server/src/api-types.ts` — additive field
- `bench/src/report.ts` — comparison wording + populate new field
- `bench/src/report.test.ts` — update assertions
- `apps/web/src/lib/replay.ts` — `runsForArm` helper
- `apps/web/src/lib/replay.test.ts` — test helper
- `apps/web/src/components/Replay.tsx` — header display
- `apps/web/src/components/Replay.test.tsx` — update assertion
- `apps/web/src/mock/sample-replay.ts` — set `runsPerArmDetail` with differing counts

## Backward compatibility

`runsPerArm` is kept. If a deployed web client loads an old replay.json without `runsPerArmDetail`, it shows the same single count for all arms as before. New replay files include both.
