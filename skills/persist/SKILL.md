---
name: persist
description: >-
  Classify and persist all work completed in this session to Reqall and
  reconcile it against recorded intent. Use at the end of a work session
  (triggered by the Stop hook), before running /compact, or when the user asks
  to save session work to Reqall.
---

# Persist Work

Classify the work completed in this session and save it to the Reqall
knowledgebase. Create one record per distinct work item — sessions often
produce multiple artifacts worth tracking. Follow the Project Identity, Session
Attribution (`session_id="agy:<conversationId>"`), Automatic Redaction, and
Duplicate Check rules in `rules/AGENTS.md`.

## Classification Table

| Work type                                                              | kind  | status                                                |
|------------------------------------------------------------------------|-------|-------------------------------------------------------|
| Bug fix                                                                | issue | resolved                                              |
| New bug discovered (not yet fixed)                                     | issue | open                                                  |
| Completed task                                                         | todo  | resolved                                              |
| New task identified (not yet done)                                     | todo  | open                                                  |
| Architectural change or decision                                       | arch  | resolved                                              |
| New or updated specification                                           | spec  | open                                                  |
| Test scenario added                                                    | test  | open                                                  |
| Session progress log: what was done, in what order, against what intent| work  | resolved (or `active` if the task continues later)    |
| Procedure: the steps for a recurring action (how to release, migrate, add a dependency) | proc | active |
| Durable reference note: fact or convention that fits no other kind     | info  | active                                                |
| Trivial / Q&A / unclassifiable                                         | --    | skip                                                  |
| Git bookkeeping only (`git add`/`commit`/`push`, `gh pr create`/`merge`)| --   | skip                                                  |

Prefer **one `work` record per session** over a pile of `todo/resolved` records
for finished steps. Work records are ephemeral: SLEEP later promotes their
durable content into spec/arch/info/proc records and deletes the log. Reserve
`todo` for things still to do and `issue` for bugs.

Write a `proc` record as numbered steps or pseudocode, one action per record.
Search for an existing procedure first and update it instead of writing a second
one; when the work showed a step of an existing procedure is wrong, correct that
record; set one `inactive` when it no longer applies. When the `kind` enum in
the tool schema does not list `proc` (older server), save the note as `info`
instead.

## Title Conventions

Prefix titles to aid scanning:
- Issues: `BUG:`, `TASK:`, `BLOCKER:`, `QUESTION:`
- Specs: `ARCH:`, `API:`, `AUTH:`, `DATA:`, `UI:`
- Work logs: `WORK:`
- Procedures: `PROC:`

## Steps

1. **Identify the project** — Preserve the hook-provided `project_name` or
   explicit argument. Call Reqall `upsert_project` with that exact name to get
   `project_id`.

   **Routing:** account-wide preferences/conventions go to `.user`;
   machine-specific config/fixes go to `.machine/<hostname>/<os-user>` (both
   named in the `SessionStart` hook output). Repo-anchored work stays in the
   repo project — when in doubt, prefer the repo project.

2. **Analyze the session** — Review the conversation for distinct work items:
   - Files created or modified
   - Bugs fixed or discovered
   - Architectural or design decisions made
   - Specs written, changed, or discussed
   - Tests added or updated
   - Tasks identified for future work
   - Procedures worked out, corrected, or found to be obsolete (how a recurring
     action is done), even when no code changed
   - Plans or findings produced by subagents

   Check the hook message for "Records this session already wrote" — if a record
   already covers the work (e.g. written by `reqall-documenter`), update it by
   `id` instead of creating a duplicate.

3. **Create or update records** — For each non-trivial work item, call Reqall
   `remember` (when offered; otherwise `upsert_record`) with `project_name` or
   `project_id`, `kind`, `status`, prefixed `title`, searchable `body`,
   `session_id` (when supported by schema), and inline `links` (when supported
   by schema; `remember` also accepts semantic/inverse labels such as
   `implemented_by`, `tested_by`, `blocked_by`, `contains`, `part_of`).

4. **Reconcile intent** — The hook message may list "Intent records written
   this session" (spec/arch records created by `intend` or an accepted plan).
   For each intent record:
   - Call `get_record` if you need its acceptance criteria. Never mark a spec
     resolved as a substitute for the `implements` link — the `Stop` hook
     verifies the link, not the status.
   - **Fulfilled** → the `work` record `implements` the intent record (inline
     `links` on `remember`/`upsert_record`, or via `reconcile`/`upsert_link`),
     with `status: "resolved"`.
   - **Partly or not fulfilled** → create a `todo`/`open` naming the gap with
     an inline link that `blocks` the intent record. Keep the `work` record
     `active`.
   - **Superseded** → update the intent record's body to the approach actually
     taken and note the change in the `work` record.
   - When connecting already-existing records or closing out fulfilled specs
     at the end of the session, prefer `reconcile` (when offered) to apply
     `links` and `status_updates` and check project link rules in one call;
     fall back to `upsert_link` / `upsert_record` on older servers.

5. **Create additional links** — Pass inline via `links` on `remember` /
   `upsert_record`, or use `reconcile` (or `upsert_link` on older servers)
   between two already-existing records:
   - Bug fix `implements` a spec
   - Test `tests` an architecture decision
   - New task is `related` to or `blocks` an existing record
   - Spec is `parent` of sub-specifications

   Use `recall` (or `search` with `include_body: true`) to find existing
   records worth linking to.

6. **Verify** — Check the record result and every inline link result (`created`
   or `existing` succeed; `error` is partial persistence — repair with
   `reconcile` or `upsert_link`, never recreate the record). Call `list_records`
   with `project_id` (and `list_links` if any link result was ambiguous) to
   confirm nothing was missed.

7. **Summarize** — Tell the user what was persisted: records created/updated,
   links established, and intent fulfilled or blocked.

## When to Skip

If the session was purely Q&A, informational, trivial, or only routine Git
bookkeeping for already-persisted work, do not create any records. Say
`"Nothing to persist."`
