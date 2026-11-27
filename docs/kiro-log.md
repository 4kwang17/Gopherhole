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
