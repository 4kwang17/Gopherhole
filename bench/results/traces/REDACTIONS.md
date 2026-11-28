# What was changed in these traces before publication

The trace files are the raw record of the benchmark runs. Two things were removed from them by `bench/scripts/redact-traces.mjs`, and nothing else:

1. **An account identifier.** Seven runs of the raw HTML arm first failed with a rate-limit error (they are kept in `replaced/`). The API's error message named the organization that made the request. That id now reads `[redacted]`.
2. **Third-party page content.** Where a tool result came from a site other than the bundled demo site, the stored text is cut to its first 600 characters and the call is marked with `resultRedaction`. The pages belong to their publishers, and a benchmark trace is no place to republish them. `resultBytes` and `resultSha256` still describe the full result, so anyone can fetch the page again and check it. 80 tool results in 49 files were cut.

Token counts, timings, tool inputs, model answers and correctness are exactly as recorded. `summary.md` and `replay.json` are generated from these fields and are the same before and after (checked by regenerating them).

Results from the demo site are stored in full, because that content is part of this repository.
