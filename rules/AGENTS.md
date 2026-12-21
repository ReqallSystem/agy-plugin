---
description: Reqall persistent semantic memory workflow, project identity, session attribution, and record hygiene for Antigravity agents.
---

# Reqall Memory Rules

The Reqall plugin provides persistent semantic memory across sessions via the `reqall` MCP server. Follow the core workflow: **search for context → record agreed intent → do the work → persist and reconcile**.

## Core Lifecycle

1. **Context at start (`reqall:context`)**: At session start, initialize the project with `upsert_project`, recall relevant records (`recall` when the server offers it, otherwise `search`), list unfinished work (`unfinished` when offered, otherwise `list_records` with `status: "open"`) and procedures (`kind: "proc"`, skipping `inactive`/`archived`; omit if the server lacks `proc`), and subscribe to project updates when instructed by the `SessionStart` hook. Follow any procedure that covers the task and correct it if a step is wrong.
2. **Search before editing**: Before making substantive changes to a file with `write_file` or `edit_file`, call Reqall `search` with the file path, `project_name`, `include_body: true`, and `max_body_chars: 2000` (when supported by the tool schema) to check for relevant specs, open issues, or architecture decisions. Use `search` here even when the server offers `recall`: a file path is a weak query and `recall` returns nothing for weak matches. Skip this for trivial edits or files you already checked in the same turn.
3. **Intent before work (`reqall:intend`)**: When scope is agreed — an implementation plan artifact (`implementation_plan.md`) is approved, or the user confirms a non-trivial change — invoke the `intend` skill *before* the first edit to find or upsert one `spec` or `arch` record and link it inline. Never create intent records for chores, questions, or single-file fixes.
4. **Incremental documentation (`reqall-documenter`)**: When the `PostInvocation` hook prompts you at a natural pause, launch the `reqall-documenter` subagent via `invoke_subagent` (with `Model: "flash"` when available) passing a concise summary of unrecorded work, `project_name`, and the session attribution label.
5. **Persist and reconcile (`reqall:persist`)**: At the end of a work session (or before running `/compact`), invoke the `persist` skill to write a `work` record (`remember` when offered, otherwise `upsert_record`) and reconcile it against any session intent records (`work --implements--> spec/arch`, or a gap `todo/open --blocks--> spec/arch`) using inline `links` (or `reconcile` when offered to link existing records, update statuses, and verify project link rules in one call). Save recurring-action steps as `proc` (`PROC:`), correct wrong procedures, and retire obsolete ones (`inactive`); fall back to `info` on older servers.

## Session Attribution

Hook messages carry a write-attribution label of the form `session_id="agy:<conversationId>"`. Pass it as the `session_id` argument on every Reqall write tool call whose schema lists `session_id` (`remember`, `reconcile`, `upsert_record`, `upsert_link`, `delete_record`, `delete_link`, `sleep_apply`, `merge_projects`; inline `links` ride along with `remember`/`upsert_record`). Omit it if the tool schema has no `session_id` argument (older server). It is correlation metadata only — never a credential, never authorization, and distinct from the subscription `subscriber` label.

## Project Identity

Preserve explicit operation arguments (including a SLEEP target). Otherwise the hook-provided `project_name` or delegated binding is authoritative: reuse its exact identity through recall, work, persistence, and verification; do not re-derive it. With no supplied binding, automatic discovery uses this order:

1. Nonempty trimmed `REQALL_PROJECT_NAME`.
2. Network Git `origin` (HTTP(S), SSH, Git, or SCP): strip trailing slashes and `.git`, retain the final two path segments. Local paths and `file:` remotes fall through.
3. Explicit user `project_name`/`project` label with `:` or `=`, or the retained session selection.
4. Nearest valid ancestor `.reqall.yml`, then `.reqall.yaml`.
5. Nearest valid package identity: `package.json`, `go.mod`, then `Cargo.toml` at each directory moving upward.
6. Exact POSIX cwd-relative path within `REQALL_WORKSPACE_ROOT` or the nearest ancestor `.reqall-workspace` marker.
7. `.machine/<short-lower-hostname>/<os-user>` (`REQALL_MACHINE_NAME` overrides hostname). Never an unconstrained cwd basename.

**Routing:** Repo-anchored work stays in the repo project. Account-wide preferences/conventions route to `.user`. Machine-specific config/fixes route to `.machine/<hostname>/<os-user>`. Do not migrate or rename existing records.

## Record Hygiene

- **Automatic redaction**: Never store secrets, credentials, huge logs, or full source files. The server replaces secret-like or high-entropy strings with placeholders such as `[redacted:github_token]` or `[redacted:high_entropy]`; a placeholder in a saved record is expected — do not resend or reword to bypass it.
- **Duplicate check**: Creating a record (`remember` or `upsert_record` without `id`) never overwrites another. `action: "deduplicated"` means the identical record already exists (treat as saved). If a call fails with `duplicate_candidate`, inspect the candidates: resend with the existing `id` to update if it is the same item, or resend with `allow_duplicate: true` if it is genuinely distinct. Omit `allow_duplicate` on older servers whose schema lacks it.
- **Inline links & verification**: Prefer passing `links` inline on `remember` (which also accepts semantic/inverse labels such as `implemented_by`, `tested_by`, `blocked_by`, `contains`, `part_of`) or `upsert_record` over a separate `upsert_link` call. Check every link result (`created`/`existing` succeed; `error` means partial persistence — repair with `reconcile` or `upsert_link`, never recreate the record).
- **Dreams (`dream` kind)**: Never request `include_dreams: true` outside the `dream` and `sleep` skills — unvetted speculative ideas stay out of normal context, review, triage, and check. Only create `dream` records when the user explicitly invokes `dream`, using `related`-only links.
