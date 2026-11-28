# Requirements: report-run-counts

## User stories

1. As a reader of summary.md, I want correct-run comparisons between arms expressed as shares (e.g. "3/3 vs 1/1") rather than raw counts, so that an arm with more runs does not appear better by construction.
2. As a reader of summary.md, I want to see how many runs each arm had, stated near the top and next to any arm comparison, so I understand what the figures mean.
3. As a user of the Replay view, I want the metadata header to show the actual run count for each arm rather than a single "Runs per arm N" figure, so the header is accurate when arms differ.

## Acceptance criteria (EARS)

- AC1: When the summary comparison lines compare correct runs between arms, they SHALL express the comparison as a share (correctRuns/runs) for each arm, not as a raw count difference.
- AC2: The summary SHALL include, near the top of the comparison section and beside each comparison bullet, the per-arm run count in the form "html: 1 run, markdown: 3 runs, gopherhole: 3 runs".
- AC3: The Replay view header SHALL show a separate run count for each arm (e.g. "Raw HTML: 1 run · Markdown reader: 3 runs · Gopherhole: 3 runs") instead of one shared "Runs per arm N".
- AC4: `ReplayData.runsPerArm` SHALL remain in the type (old replay files and deployed clients keep working); new fields SHALL be additive only.
- AC5: `npm test`, `npm run typecheck`, and `npm run build` SHALL pass after all changes.
- AC6: Running `npm run bench -- report` from the existing traces SHALL regenerate summary.md and replay.json with identical token figures and correct-run counts, changing only the comparison wording and the per-arm run-count fields.
