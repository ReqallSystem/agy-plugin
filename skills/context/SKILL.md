---
name: context
description: >-
  Initialize the Reqall project and gather relevant semantic memory before
  starting work. Use at session start (triggered by the SessionStart hook) or
  whenever the user asks to load Reqall context for the current project.
---

# Gather Context

Load project context from Reqall before starting work. Follow the Project
Identity and Session Attribution rules in `rules/AGENTS.md`.

## Steps

1. **Identify and ensure the project exists** — Use the authoritative
   `project_name` from the `SessionStart` hook message (or explicit argument).
   Call Reqall `upsert_project` with that exact name to get `project_id`.

2. **Search for relevant context** — Call Reqall `search` with a natural
   language query derived from the user's prompt or task description, passing
   `project_name` to prioritize results from the current project. Pass
   `include_body: true` (when supported by the tool schema) so full record
   bodies arrive in one call within the server's char budget without extra
   `get_record` round-trips, and pass `status` (e.g. `status: "open"`) when
   filtering to active items.

3. **List open records** — Call Reqall `list_records` with `project_id` and
   `status: "open"` to surface active issues, specs, and todos.

4. **List procedures** — A procedure (`kind: "proc"`) is how a recurring action
   is done in this project: releasing, migrating, adding a dependency. Call
   Reqall `list_records` with `project_id` and `kind: "proc"`, no status filter,
   and pass over any that are `inactive` or `archived`; if `total` exceeds the
   page, fetch the rest with `offset`. When one covers the task, call
   `get_record` and follow its steps. If the work shows a step is wrong or
   missing, correct the procedure with `upsert_record` (pass its `id`) before
   finishing. Skip this step when the `kind` enum in the tool schema does not
   list `proc` (older server).

5. **Subscribe once (OAuth sessions)** — When the `SessionStart` hook message
   includes a `subscribe_project` step, call Reqall `subscribe_project` with
   `project_id` and `subscriber` set to the `conversationId` from the hook
   message. Each session keeps its own cursor starting at the current head.
   Skip when omitted (already subscribed, or hooks poll directly via
   `REQALL_API_KEY`). If the tool does not exist, the server predates
   subscriptions — say nothing and continue.

6. **Check impact (if relevant)** — If the task involves changing an existing
   record or component, call Reqall `impact` with `direction: "semantic"` (when
   supported by the tool schema) to surface downstream implementations
   (`implemented_by`), tests (`tested_by`), dependents (`blocks`), sub-items
   (`contains`), and related records. Skip for new work or simple questions.

7. **Present context** — Summarize findings concisely:
   - Relevant records from search
   - Open items for this project
   - Procedures that cover the task
   - Impact analysis results (if run)

   Call `get_record` only if a relevant record's body was omitted or marked
   `body_truncated: true` (or on older servers without `include_body`).

8. **Hand off to intent (if scope is agreed)** — If the task has agreed scope
   — an implementation plan was approved, or the user requested a specific,
   non-trivial change — invoke the `intend` skill before the first edit so the
   spec/arch record exists and is linked. Skip for chores, questions, and
   single-file fixes.

## When to Skip Steps

- Simple question or chat (no coding task): only run step 2 (search).
- Search returns nothing: say so and proceed — the project may be new.
- No open records: omit step 3 output.
- No procedures: omit step 4 output.

## Subscribed Updates

On subsequent turns, the `PreInvocation` hook either injects
`## Reqall updates since last turn` (API-key mode: the hook polled directly) or
asks you to call `poll_subscriptions` with `subscriber=<conversationId>` and
`project_id` (OAuth mode). Events are records changed by other sessions,
teammates, or SLEEP; treat them as background context and fetch with
`get_record` before relying on one. Suppress an event only when `actor=self`
**and** its `session_id` equals this session's `agy:<conversationId>` label;
keep events with a null or different label, including another session's edits
to records this session wrote. Only when events carry no `session_id` field at
all (older server) fall back to skipping `actor=self` events for records this
session wrote.
