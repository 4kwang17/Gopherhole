# Kiro work log

A factual record of what was done with Kiro in this repository, for the submission write-up. One entry per session. Only what happened goes here.

How the sessions are run: Kiro CLI 3.6.2, signed in on the free plan, driven without a terminal UI (`kiro-cli chat --no-interactive`). The prompts are written by Claude Code acting for the repository's owner; Kiro reads the repository, decides what to do, edits the files and runs the commands. Claude Code then checks the result, sends corrections back to Kiro when something is wrong, and makes the commit. The code base that existed before the first entry (commits `ae8d22c` and `8c7c521`) was written with Claude Code, not with Kiro.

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

### What the hooks did

- Not yet verified: whether the agent's `agentSpawn`, `postToolUse` and `stop` hooks fired in these unattended runs. Kiro mentioned the start hook's output once (it saw the agent file as modified at session start), which suggests `agentSpawn` ran. Check this before describing hooks in the write-up.
