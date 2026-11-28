# Tasks: report-run-counts

- [x] 1. Add `runsPerArmDetail?: Readonly<Record<ArmId, number>>` to `ReplayData` in `packages/server/src/api-types.ts`.
- [x] 2. Update `bench/src/report.ts`: fix the comparison bullets to compare shares, add per-arm run counts near the top, and populate `runsPerArmDetail` in the replay output.
- [x] 3. Update `bench/src/report.test.ts` to assert the new wording and the new field.
- [x] 4. Add `runsForArm` helper to `apps/web/src/lib/replay.ts` and test it in `replay.test.ts`.
- [x] 5. Update `Replay.tsx` to show per-arm run counts in the metadata header.
- [x] 6. Update `apps/web/src/mock/sample-replay.ts` to set `runsPerArmDetail` with html: 1, markdown: 3, gopherhole: 3.
- [x] 7. Update `Replay.test.tsx` to assert the new header text.
- [x] 8. Run `npm run bench -- report` and verify only the targeted lines changed in `bench/results/`.
