# Reqall Antigravity Plugin

Persistent semantic memory for Google Antigravity agents (`agy` CLI, Antigravity IDE, and Antigravity 2.0).

Automatically gleans project context at session start, enforces memory hygiene via always-on plugin rules, records agreed intent before work begins (including `/plan` artifacts), documents work incrementally via a lightweight background subagent, persists and reconciles session outcomes on turn completion, and surfaces memory changes made by other sessions while you work — backed by the Reqall knowledgebase.

## Installation

Install directly from this repository using the Antigravity CLI:

```bash
agy plugin install https://github.com/ReqallSystem/agy-plugin
```

Or install from a local checkout:

```bash
agy plugin install /path/to/agy-plugin
```

Verify the installation:

```bash
agy plugin list
```

## Setup

No configuration is required for interactive use. `mcp_config.json` connects to `https://www.reqall.net/mcp` over Streamable HTTP; on first connection Antigravity automatically completes the browser OAuth 2.0 flow.

### Self-hosted or Headless / CI (`REQALL_API_KEY`)

1. **Hook direct polling & self-hosted URL**: Set `REQALL_API_KEY` (from your Reqall account settings at [reqall.net](https://www.reqall.net)) and optionally `REQALL_URL` (base origin only, without `/mcp`) in your environment. When `REQALL_API_KEY` is set, the `PreInvocation` hook polls subscriptions directly without a model round-trip.
2. **Headless MCP authentication**: Override the `reqall` server entry in `~/.gemini/config/mcp_config.json` with a static `Authorization` header:

```json
{
  "mcpServers": {
    "reqall": {
      "url": "https://www.reqall.net/mcp",
      "headers": {
        "Authorization": "Bearer ${REQALL_API_KEY}"
      }
    }
  }
}
```

## Antigravity-Native Features

This plugin is built specifically around Antigravity's customization architecture rather than a minimal shim:

- **Always-on Plugin Rules (`rules/AGENTS.md`)**: Automatically merged into the agent's rule set whenever the plugin is enabled, keeping core memory discipline (project identity, `agy:<conversationId>` attribution, search-before-edit, intent-before-work, redaction, duplicate handling) active across every turn without duplicating boilerplate in each skill.
- **Two-Stage `PostToolUse` → `PostInvocation` Nudges**: Antigravity's `PostToolUse` hook is side-effect-only for context injection, while `PostInvocation` supports `injectSteps`. `post-tool.js` records activity and queues throttled documenter or plan-artifact nudges in `PLUGIN_DATA`, and `post-invocation.js` injects them cleanly via `injectSteps`.
- **Turn-Gated `PreInvocation`**: Antigravity fires `PreInvocation` before *every* model call in a turn (`invocationNum: 0, 1, 2...`). `pre-invocation.js` short-circuits immediately when `invocationNum > 0` so project-hint extraction, intent nudges, and subscription polling run once per user message with zero overhead on tool-call rounds.
- **Plan Artifact Detection**: Detects `implementation_plan.md` writes inside `artifactDirectoryPath` and queues an unthrottled `intend` reminder once the plan is approved.
- **Dual MCP Tool Tracking**: `reqall-track.js` matches both Antigravity's lazy-loaded `call_mcp_tool` and eager `mcp_<server>_<tool>` naming conventions, and optionally inspects the tail of `transcriptPath` to recover server-assigned IDs and inline link results.
- **Termination-Aware `Stop` Continuation**: Uses Antigravity's `continuationActive` flag and `{"decision": "continue", "reason": "..."}` contract, and only holds turns ending with `terminationReason: "NO_TOOL_CALL"` (never interrupting `USER_CANCELED`, `ERROR`, or budget/invocation limits).
- **Lightweight Documenter Subagent**: `agents/reqall-documenter.md` is designed to be launched via `invoke_subagent` with `Model: "flash"` for fast, low-cost incremental documentation.
- **Automatic `PLUGIN_DATA` Hygiene**: Since Antigravity has no `SessionEnd` event, `SessionStart` prunes state files older than 7 days automatically.
- **Suggested Prompts**: `plugin.json` includes `suggestedPrompts` for quick-start Reqall workflows in Antigravity surfaces.

## What It Does

### Hooks (`hooks.json`)

All hooks are dependency-free Node scripts (`dist/src/hooks/*.js`) using Antigravity's strict camelCase protojson stdin/stdout contracts:

| Event | Script | Behavior |
|-------|--------|----------|
| `SessionStart` | `session-start.js` | Prunes stale `PLUGIN_DATA` state, resolves project identity, and injects `context` bootstrap + `subscribe_project` instructions via `injectSteps` |
| `PreInvocation` | `pre-invocation.js` | Runs on `invocationNum === 0`: remembers `project_name=` hints from `lastUserInput`, injects throttled `intend` nudges, and polls subscriptions (direct with `REQALL_API_KEY`, or via model in OAuth mode) |
| `PostToolUse` (`write_file\|edit_file\|run_command\|invoke_subagent`) | `post-tool.js` | Classifies mutating activity (ignoring read-only commands and successful Git bookkeeping like `git add`/`commit`/`push` and `gh pr create`/`merge`; failed commands always count), detects `implementation_plan.md` artifacts, tracks `reqall-documenter` completion, and queues nudges |
| `PostInvocation` | `post-invocation.js` | Drains queued plan-intent or documenter nudges from `post-tool.js` and injects them via `injectSteps` |
| `PreToolUse` / `PostToolUse` (`call_mcp_tool\|mcp_.*\|invoke_subagent`) | `reqall-track.js` | Side-effect bookkeeping: tracks `write_started` timestamps, `reqall-documenter` launches, written/consulted intent records (`spec`/`arch`), outcome records, inline/repaired links, `project_id`, and subscription bindings |
| `Stop` | `stop.js` | Holds normal turn completion (`NO_TOOL_CALL`) when work or written intent is owed, verifies reconciliation on `continuationActive: true`, and re-continues at most once if a written intent remains unlinked |

### Skills (`skills/`)

- `context` — Initialize project and gather relevant context before starting work
- `intend` — Record agreed intent (one `spec` or `arch` record plus inline links) before starting work
- `persist` — Classify and persist all work completed in a session, reconciling against recorded intent
- `document` — Incrementally document a single work summary (used by `reqall-documenter`)
- `review` — Interactive review and triage of open records
- `triage` — Interactively classify incoming bugs/requests and create prioritized records
- `sleep` — Compress project memory: consolidate, split, compact, skip, crosslink, and promote/discard work logs

### Agents (`agents/`)

- `reqall-documenter` — Background subagent that classifies and persists incremental work summaries, silently skipping trivial changes.

## Project Identity Precedence

1. `REQALL_PROJECT_NAME` environment variable
2. Network Git `origin` remote (final two path segments, `.git` stripped)
3. Explicit `project_name=` / `project:` label in the user's prompt (retained per session)
4. Nearest ancestor `.reqall.yml` or `.reqall.yaml`
5. Nearest ancestor `package.json`, `go.mod`, or `Cargo.toml`
6. POSIX cwd-relative path within `REQALL_WORKSPACE_ROOT` or nearest ancestor `.reqall-workspace` marker
7. `.machine/<short-lower-hostname>/<os-user>` (`REQALL_MACHINE_NAME` overrides hostname)

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `REQALL_API_KEY` | unset | Bearer token for direct hook polling and headless/CI use |
| `REQALL_URL` | `https://www.reqall.net` | Server origin used by hooks in API-key mode |
| `REQALL_PROJECT_NAME` | auto-detected | Explicit project identity override |
| `REQALL_WORKSPACE_ROOT` | unset | Workspace root for relative project naming |
| `REQALL_MACHINE_NAME` | short hostname | Overrides hostname segment of `.machine/<host>/<user>` |
| `REQALL_INTENT_INTERVAL_MIN` | `15` | Minimum minutes between `PreInvocation` intent nudges (`0` disables throttling) |
| `REQALL_DOC_INTERVAL_MIN` | `10` | Minimum minutes between incremental documenter nudges (`0` disables throttling) |
| `REQALL_PERSIST_INTERVAL_MIN` | `30` | Minimum minutes between `Stop` persist continuations for active sessions |
| `REQALL_IDLE_PERSIST_INTERVAL_MIN` | `0` | Minimum minutes between `Stop` persist continuations for chat-only sessions (`0` disables) |
| `REQALL_POLL_INTERVAL_MIN` | `0` | Minimum minutes between subscription polls (`0` polls every turn) |

## Development

```bash
npm install
npm run build     # tsc -> dist/
npm test          # build + node --test tests/hooks.test.mjs
npm run validate  # agy plugin validate . --strict
npm run clean     # remove dist/
```

`dist/` is committed so the plugin installs directly from this git repository — rebuild and commit `dist/` whenever `src/` changes.

## License

MIT
