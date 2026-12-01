# Kiro work log

A factual record of what was done with Kiro in this repository, for the submission write-up. One entry per session. Only what happened goes here.

How the sessions are run: Kiro CLI (3.6.2 on 28 November, 3.7.0 on 2 December), signed in on the free plan, driven without a terminal UI (`kiro-cli chat --no-interactive`). The prompts are written by Claude Code acting for the repository's owner; Kiro reads the repository, decides what to do, edits the files and runs the commands. Claude Code then checks the result, sends corrections back to Kiro when something is wrong, and makes the commit. The code base that existed before the first entry (commits `ae8d22c` and `8c7c521`) was written with Claude Code, not with Kiro.

Models offered on this plan: `auto`, `claude-sonnet-4.5`, `claude-haiku-4.5` and several open-weight models. Sessions use `auto` unless an entry says otherwise.

## 2026-11-28

### 1. First contact (read-only)

- Asked Kiro which steering files it had loaded and what the repository is. It listed the four files with `inclusion: always` (`product.md`, `tech.md`, `structure.md`, `gopher-protocol.md`) and summarized the project correctly.
- Asked Kiro, from its own documentation, what this CLI version supports. Its answers: the three-file spec scaffold of the IDE is not a CLI feature (the CLI has a planning agent instead); hooks live in an agent's configuration with the triggers `agentSpawn`, `userPromptSubmit`, `preToolUse`, `postToolUse` and `stop`; steering files with `inclusion: fileMatch` are not loaded automatically by the CLI.

### 2. Custom agent `gopherhole-dev`

- Prompt: create `.kiro/agents/gopherhole-dev.json` for feature work in this repository, with the steering files as resources, three hooks, the project's own MCP endpoint as a server, and a spec-first working rule.
- Kiro wrote the file: a system prompt, tools (`read`, `write`, `shell`, `grep`, `glob`, `code`), shell allow and deny lists (commit, push and publish denied), resources, hooks and the MCP server `gopherhole` at `http://localhost:8090/mcp`.
- Hooks it wrote: at start, print `git status` and the last five commits; after a file write under `packages/core/`, run the core tests; at stop, run the typecheck and the whole test suite.
- Corrections sent back to Kiro, which it made: it had listed only the four always-on steering files as resources (now all seven); the write hook matched only relative paths (now it also handles absolute ones, using the event's `cwd`).
- Checked: `kiro-cli agent validate --path .kiro/agents/gopherhole-dev.json` exits 0.
- Credits used so far, all sessions: 3.14 of 50.

### 3. Deployment to a Google Cloud VM, spec-first (agent `gopherhole-dev`)

- Prompt: build the deployment for an existing Debian 12 e2-micro VM, spec-first, without running gcloud or contacting the VM.
- Kiro wrote the spec first: `.kiro/specs/gce-deploy/requirements.md` (user stories with acceptance criteria), `design.md` and `tasks.md`, then worked through the tasks and ticked them off.
- Kiro wrote `deploy/gce/install.sh`, `deploy.sh`, `gopherhole.service`, `nginx-gopherhole.conf`, `check.sh` with `check.test.ts`, and `README.md`, and added the test folder to the root Vitest config.
- Its own decisions: nginx as the reverse proxy with Certbot for certificates; releases under `/opt/gopherhole/releases/<timestamp>` with a `current` link; an environment file written once; a systemd unit with only `CAP_NET_BIND_SERVICE`, `NoNewPrivileges`, `ProtectSystem=strict` and a 768 MB memory limit.
- What went wrong in the session itself:
  - The agent's write tool was not trusted in the first unattended run, so Kiro wrote files through `node -e` shell commands. That mangled quoting in several places. The run was then cut off by a service throttle.
  - Resumed with all tools trusted. Kiro re-read its own files and fixed the damage: an `awk` program whose `$1` had been eaten (the checksum comparison would always have failed), a broken `trap`, and a stray carriage return.
- Review findings sent back to Kiro, each fixed by Kiro:
  1. It pinned Node.js 26.14.0, which does not exist. Now 26.13.1, overridable.
  2. The nginx file declared `listen 443 ssl` with no certificate, which nginx refuses to load. Removed; Certbot adds the TLS server when asked.
  3. Certbot ran on every install with `--agree-tos`. TLS is now opt-in through `--tls`.
- Failures of the real deployment sent back to Kiro, each fixed by Kiro:
  4. `deploy.sh` exited 141: `tar -tzf | head -40` under `pipefail` once the archive held more than 40 files. Fixed, with a check that builds a 50-file archive.
  5. The service never started: the official Node.js binary needs `libatomic.so.1`, which the Debian cloud image lacks. Kiro added the package, a `node --version` check at install time, and a wait for the service to become active that fails with the journal's last lines.
- Result: the third run of `deploy.sh` succeeded. Checked from outside the VM: the root menu on TCP 70, `/healthz`, `/api/info`, an MCP `tools/call`, the RFC 1436 page fetched through the gateway, and port 8080 closed.
- Kiro's offline checks: `check.sh` 38 of 38; the repository's suite 936 tests passing.
- Side effect: the CLI rewrote `.kiro/agents/gopherhole-dev.json` into its newer agent format when the agent was first used. It still validates.
- Credits used so far, all sessions: 25.14 of 50. This feature took about 22 of them across five sessions.

### 4. Reporting run counts per arm, spec-first (agent `gopherhole-dev`)

- Why: after the benchmark ran with 3 runs per task in two arms and 1 run in the raw HTML arm, two generated outputs misled. The summary's "more correct runs" lines compared counts (3 of 3 against 1 of 1), and the Replay header said "Runs per arm 3".
- Kiro wrote `.kiro/specs/report-run-counts/` (requirements, design, tasks), then changed `bench/src/report.ts`, added an optional `runsPerArmDetail` field to `ReplayData`, and updated the Replay view, its helper and their tests.
- Kiro regenerated `bench/results/summary.md` and `replay.json` from the existing traces. Checked by diff: only the run-count line, the three comparison lines, the "did worse" line and the new field changed. No token figure and no correct-run count changed.
- No corrections were needed. 940 tests pass. One session, about 6 credits.
- Deployed to the live VM the same day.

### 5. Four follow-up fixes (agent `gopherhole-dev`)

- Prompt: four small bug fixes in one batch, no new spec folder; record them as ticked follow-up items in the two existing specs' `tasks.md`.
- Replay view: the per-arm run counts in the header ran together ("Raw HTML: 1Markdown reader: 3Gopherhole: 3"). Kiro separated them ("Raw HTML 1 · Markdown reader 3 · Gopherhole 3").
- Replay view: durations showed fractional milliseconds ("41,778.467202 ms"). Kiro changed `formatMs` to seconds with one decimal from 1000 ms up ("41.8 s") and whole milliseconds below, and added `apps/web/src/lib/format.test.ts`.
- `deploy.sh`: the Gopher port check now retries for up to 20 seconds, and with `--tls` the health check uses HTTPS and confirms that plain HTTP redirects. Kiro added five assertions to `check.sh` and updated the deployment README. These were the two open issues from session 3.
- No corrections were needed. 947 tests pass, typecheck and build pass, `check.sh` 42 of 42. One session, about 4 credits.
- Deployed to the live VM the same day with `deploy.sh --tls`. Every check passed on this redeploy, including the two that had reported false failures before.

### What the hooks did

Checked on 28 November by asking Kiro, in an unattended session with no tools allowed, to quote the hook output it had received:

- `agentSpawn` (start of session): confirmed. Kiro quoted a block headed "[Session Start Hook Output]" holding the repository state and the two most recent commits, with the correct hash of a commit made minutes earlier.
- `stop` (end of turn): not confirmed. Asked in the next turn of the same conversation, Kiro said it had received no stop-hook output. Either the hook does not run in unattended mode or its output is not carried into the next turn. Do not claim it ran.
- `postToolUse` (after a write under `packages/core/`): not exercised. No session so far has written under `packages/core/`.

### Deployment notes

- The two false failures in `deploy.sh`'s checks (the Gopher port checked once, too early; `/healthz` requested over plain HTTP after HTTPS was on) were sent back to Kiro and fixed in session 5.
- HTTPS was enabled with `deploy.sh --tls` on 28 November: Certbot obtained the certificate and added the TLS server and the redirect to the nginx configuration, as Kiro's design intended.

### Credits

- 35.01 of 50 used at the last check on 28 November (`/usage`). The free plan resets on 1 December.

## 2026-12-02

The free plan's credits reset on 1 December. Kiro CLI 3.7.0.

### 6. Kiro reads documentation through Gopherhole, then builds a Kiro power (agent `gopherhole-dev`)

- 6a. Prompt: make the deployed gateway available to Kiro as an MCP server. Kiro added `gopherhole-live` (`https://136-87-128-176.sslip.io/mcp`) to the custom agent next to the localhost server, allowed its three read-only tools without prompts, and created `.kiro/settings/mcp.json` for the default agent and the IDE. The CLI rewrote the agent file in its own format while doing so; Kiro then added the allow rules the CLI had left out. `kiro-cli agent validate` exits 0. About 1.4 credits.
- 6b. Prompt: build a Kiro power in `power/`, spec-first, learning what a power is only by reading Kiro's documentation through the `gopherhole-live` tools, with no other way of fetching pages. Kiro made 38 calls to the gateway's `menu` and `read` tools, over 35 selectors on kiro.dev (the powers overview, the page on creating a power, and the MCP configuration pages), and listed every selector it read in the spec's Sources table. It then wrote `.kiro/specs/kiro-power/` (requirements, design, tasks) and the power: `plugin.json`, `mcp.json`, `dev.kiro/INSTRUCTIONS.md` and `dev.kiro/steering/browsing.md`. About 4.8 credits.
- One thing the documentation did not say: the schema for a power's `mcp.json` requires `"type": "streamable-http"` for a remote server. Kiro found this by validating its files against the Agent Plugins JSON schemas, which it fetched directly from agent-plugins.org (the gateway serves HTML pages, not JSON). The spec says so.
- Review findings sent back to Kiro (6c), each fixed by Kiro:
  1. `plugin.json` gave `https://github.com/gopherhole/gopherhole` as the author's URL, which does not exist. Now the real repository, also added as the optional `repository` field.
  2. The README did not mention the power. Kiro added it to the layout and wrote a short install section from the documentation's "testing locally" steps, which it re-read through the gateway.
  3. The spec's Sources section now says the schemas were not read through the gateway.
- Checked by hand: the tool names, the `max_tokens` argument and the continuation behaviour the power describes match the live server's `tools/list`. The power has not yet been installed in the Kiro IDE.

### 7. Correctness properties for the Gopher codec, spec-first (agent `gopherhole-dev`)

- Prompt: derive the codec's correctness properties from the protocol steering file and from RFC 1436, read through `gopherhole-live`; map each to the existing tests; add property tests for the gaps; do not change the codec unless a property fails.
- Kiro read RFC 1436 through the gateway (9 tool calls: the RFC's menu and the menu of section 3, then sections 1, 2, 3.4, 3.5, 3.8 and 3.9) and wrote `.kiro/specs/codec-properties/` with 11 properties, each stated as "for all ..." with its RFC section or steering rule.
- Coverage it found: 4 covered, 5 partly covered (unit tests only), 2 missing (no forbidden character inside any field of the wire output; the sanitizer never adds bytes). It added 14 fast-check tests to `packages/core/src/codec.property.test.ts`.
- Two of its new tests failed at first, one of them twice. Each time the test was wrong, not the codec: a line splits on TAB into four fields, not three; a fractional port is truncated, not zeroed; and `-0` needs normalizing before comparison. No codec code changed.
- Review finding sent back to Kiro (7b), fixed by Kiro: property P9 was titled "selector length at most 255 bytes" and its acceptance criterion claimed the codec enforces that cap, which it does not (the renderer does, covered by the compiler's invariant 5), and the test for P9 checked something else. Kiro rewrote P9 to state what is true and tested: the sanitizer never adds bytes and is idempotent.
- Second review finding (7c), fixed by Kiro: the coverage table marked P10 as missing although `parseRequest` has six unit tests, and Kiro's own report had called it partly covered. The spec now reads 4 covered, 5 partly covered, 2 missing.
- 964 tests pass; typecheck passes.

### What the hooks did on 2 December

- `agentSpawn`: confirmed again. Asked to quote hook output, Kiro quoted the repository-state block from the start of session 7.
- `postToolUse` (after a write under `packages/core/`): session 7 wrote under `packages/core/`, but Kiro did not report receiving the hook's output. Still not confirmed. Do not claim it ran.

### Credits on 2 December

- About 13 of 50 used after sessions 6a to 7c (`/usage` showed 12.88).
