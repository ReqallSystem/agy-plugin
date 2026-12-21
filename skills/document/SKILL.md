---
name: document
description: >-
  Document a single work item incrementally in Reqall by upserting a record and
  inline links. Used by the reqall-documenter background subagent after tool
  activity; lighter-weight than the full session persist skill.
---

# Document Work Item

Used by the `reqall-documenter` background subagent to incrementally persist
work as it happens. Lighter-weight than `persist` — documents a single work
summary rather than reconciling an entire session. Follow the Project Identity,
Session Attribution (`session_id="agy:<conversationId>"`), Automatic Redaction,
and Duplicate Check rules in `rules/AGENTS.md`.

## When to Skip

Do **not** create a record for:
- Read-only operations (reading files, searching, listing)
- Trivial or failed commands (unless a useful failure diagnosis merits an
  `issue` or `info` record)
- A test run that produced no new findings
- Successful Git bookkeeping (`git add`/`commit`/`push`/`fetch`/`pull`,
  `gh pr create`/`merge`) for already-documented work
- Formatting-only changes with no semantic impact

Only document **meaningful** work: file creation, substantive edits,
build/deploy changes, database migrations, configuration changes, etc.

## Classification Table

| Work type                                                        | kind  | status   |
|------------------------------------------------------------------|-------|----------|
| Bug fix                                                          | issue | resolved |
| New bug discovered (not yet fixed)                               | issue | open     |
| Completed task                                                   | todo  | resolved |
| New task identified (not yet done)                               | todo  | open     |
| Architectural change or decision                                 | arch  | resolved |
| New or updated specification                                     | spec  | open     |
| Test scenario added                                              | test  | open     |
| Progress on a larger task (a step, not a standalone deliverable) | work  | active   |
| Procedure: the steps for a recurring action (how to release, migrate, add a dependency) | proc | active |
| Durable reference note: fact or convention that fits no other kind | info  | active   |
| Trivial / no-op / Git bookkeeping only                           | --    | skip     |

Prefer updating the session's existing `work` record (found via search) over
creating one per tool use.

Write a `proc` record as numbered steps or pseudocode, one action per record.
Search for an existing procedure first and update it instead of writing a second
one; when the work showed a step of an existing procedure is wrong, correct that
record; set one `inactive` when it no longer applies. When the `kind` enum in
the tool schema does not list `proc` (older server), save the note as `info`
instead.

## Title Conventions

Prefix titles: `BUG:`, `TASK:`, `BLOCKER:`, `ARCH:`, `API:`, `AUTH:`, `DATA:`,
`UI:`, `FEAT:`, `REFACTOR:`, `PROC:`, `WORK:`.

## Steps

1. **Identify the project** — Route by content: account-wide preferences to
   `.user`, machine-specific fixes to `.machine/<hostname>/<os-user>`, and
   repo-anchored work to the provided `project_name`. Call `upsert_project` to
   get `project_id`.
2. **Evaluate the work** — If trivial, output `Nothing to document.` and stop.
3. **Search for existing records** — Call `recall` (when offered; otherwise
   `search` with `include_body: true` when supported) with a short description
   of the work. If an existing record covers it, update that record via
   `remember` (when offered; otherwise `upsert_record`, passing its `id`)
   rather than creating a duplicate.
4. **Persist the record** — Call `remember` (when offered; otherwise
   `upsert_record`) with `project_name` or `project_id`, `kind`, `status`,
   prefixed `title`, searchable `body` (what was done, why, file paths),
   `session_id` (if supported), and inline `links` (if supported). Link a
   `work` record as `implements` toward an existing spec/arch intent when one
   exists.
5. **Check results** — Verify the record and every inline link result (`created`
   or `existing`). Repair any `error` link with `reconcile` or `upsert_link`,
   never by recreating the record.
6. **Summarize** — Output one line per saved record:
   `Documented: #<id> <kind> "<title>" (created|updated)`
   (or `Nothing to document.` if skipped, or `Incomplete: <what is missing>` if
   part of the summary could not be saved).
