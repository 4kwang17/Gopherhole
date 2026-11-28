---
inclusion: fileMatch
fileMatchPattern: ["bench/**", "apps/web/src/**/replay*", "README.md"]
---
# Benchmark rules

The benchmark exists to test the product's claim honestly, including the possibility that it is false.

## Arms

Every task runs in three arms with the same model, system prompt, step limit and starting URL:
1. Raw HTML: one tool that returns the page's HTML.
2. Markdown reader: one tool that returns the whole page converted to markdown locally, with scripts and styles removed and links kept, which is what common fetch-as-markdown tools do. No third-party reader service. Do not use a readability-style article extraction as the baseline: it drops navigation links, cannot follow a multi-page task, and would make the baseline unfairly weak.
3. Gopherhole: the menu, read and search tools, exactly as the MCP endpoint serves them.

All three arms get their pages through the same gateway fetch (`Gateway.source` and `Gateway.resolve`), so they work from the same bytes.

## Tasks

- Tasks are multi-step questions with a checkable answer, defined in `bench/tasks/`, each against an allowlisted site.
- Fix the task list before the first full run. Do not drop a task because Gopherhole lost it.

## Measuring

- Record per run: input tokens, output tokens, tool calls, wall-clock time, final answer, and whether the answer was correct. Token counts come from the model API's usage fields.
- Run each task at least 3 times in the markdown and Gopherhole arms and report the median, with the spread. The raw HTML arm runs once per task: in the pilot it was 93% of the cost, and its role is the reference point, not the comparison. This was decided on cost before the full run, and the summary shows the run count beside every figure.
- Save every raw trace in `bench/results/`. Summary tables are generated from the traces by a script, never typed by hand.

## Results that need no model

Two tables are computed directly from pages, with no model involved, and are labelled as such:

- Static sizes: for each page, the bytes of the raw HTML, of the markdown conversion, and of what Gopherhole serves. Token figures in this table are estimates from the project estimator and say so.
- Hidden-instruction survival: for each planted instruction on the demo site, whether its text is present in what each arm hands to a model. This shows what reaches a model, not whether a model obeys it.

## Reporting

- Report every arm and every task, including losses.
- State the model, the date and the number of runs beside any figure.
- Compare against the markdown reader first. Beating raw HTML alone is not the claim.
