---
name: review
description: >-
  Interactive review and triage of open Reqall records for the current project.
  Use when the user asks to review, clean up, or triage open Reqall records,
  issues, specs, or todos.
---

# Review Open Records

Walk through open records for the current project and triage them interactively
with the user. Follow the Project Identity and Session Attribution
(`session_id="agy:<conversationId>"`) rules in `rules/AGENTS.md`.

## Steps

1. **Identify the project** — Preserve an explicit project argument or the
   authoritative hook binding. Call Reqall `upsert_project` with that exact
   name to get `project_id`.

2. **Fetch open records** — Call Reqall `list_records` with `project_id` and
   `status: "open"`. If the user specified a kind filter (e.g., "review my
   issues"), pass `kind` accordingly; otherwise fetch all kinds. Follow
   pagination before claiming every record was reviewed.

3. **Present each record** — For each open record, show its id, kind, title,
   and status. Call `get_record` for the full body if needed. Ask the user:
   - Is this still relevant?
   - Should the status change (resolve, archive)?
   - Does it need more detail or updates?
   - Are there related records to link?

4. **Apply updates** — Based on user responses:
   - `upsert_record` with the record's `id` and only changed fields; pass new
     relationships inline via `links` on that same call
   - `upsert_link` only for a new relationship between two records that are
     otherwise unchanged
   - `delete_record` only if explicitly requested
   - A status change is not implementation evidence: do not resolve a `spec` or
     `arch` record solely because the user says work is done — that belongs to
     an outcome record that `implements` it.

5. **Verify and summarize** — Check each record and link result (`created` /
   `existing` succeed; `error` is a partial failure to repair with `upsert_link`,
   never by recreating the record). Report what changed separately from
   anything that failed.
