---
name: triage
description: >-
  Interactively classify an incoming bug report, feature request, or issue,
  gather structured details, check for duplicates, and create a prioritized
  Reqall record. Use when the user wants to triage or file a new issue into
  Reqall.
---

# Triage Incoming Issue

Interactively classify a new issue or request from the user, gather structured
details, check for duplicates, and create a well-formed Reqall record with
priority. Follow the Project Identity, Session Attribution
(`session_id="agy:<conversationId>"`), Automatic Redaction, and Duplicate Check
rules in `rules/AGENTS.md`.

## Category Table

| Category             | kind  | prefix   | priority hint         |
|----------------------|-------|----------|-----------------------|
| Bug report           | issue | BUG:     | P0–P2 based on impact |
| Feature request      | spec  | FEAT:    | P2–P4 typically       |
| Account / billing    | issue | ACCOUNT: | P1–P2 typically       |
| How-to / docs gap    | todo  | DOCS:    | P3–P4 typically       |
| Integration question | issue | INTEG:   | P2–P3 typically       |

## Priority Scale

| Level | Meaning                                                      |
|-------|--------------------------------------------------------------|
| P0    | Critical — system down, data loss, security, no workaround   |
| P1    | High — major functionality broken, painful workaround        |
| P2    | Medium — degraded feature, reasonable workaround             |
| P3    | Low — minor issue, cosmetic, nice-to-have                    |
| P4    | Wishlist — enhancement idea, future consideration            |

## Steps

1. **Identify the project** — Preserve an explicit project argument or the
   authoritative hook binding. Call Reqall `upsert_project` with that exact
   name to get `project_id`.

2. **Get the initial description** — Ask the user to describe their issue or
   request in their own words (or use the description already provided).

3. **Classify the category** — Determine the category from the Category Table.
   Tell the user the classification and ask them to confirm or correct it.

4. **Gather structured details** — Ask targeted follow-up questions only for
   what is missing:
   - **Bug report**: reproduction steps, expected vs actual, environment,
     frequency, errors/logs, severity/workaround.
   - **Feature request**: use case / user story, affected users, current
     workaround, desired behavior, acceptance criteria.
   - **Account / billing**: account context, plan/tier, specific issue, urgency.
   - **How-to / docs gap**: goal, what was tried, docs consulted, gap/confusion.
   - **Integration question**: service/API, versions, error responses, snippet.

5. **Search for duplicates** — Call `search` with a natural language summary
   and `project_name`, plus `list_records` with `project_id`, matching `kind`,
   and `status: "open"`.
   - If potential duplicates exist, show them and ask whether this is the same
     issue, related, or new.
   - If duplicate: update the existing record via `upsert_record` (pass `id`)
     and stop.
   - If related: proceed to create a new record and link it inline in step 7.

6. **Determine priority** — Propose a priority from P0–P4 based on severity,
   scope, workaround availability, and category hints, and let the user confirm
   or override it (use `ask_question` if helpful).

7. **Create the record** — Call `upsert_record` with:
   - `project_id` from step 1
   - `kind` from the Category Table, `status: "open"`
   - `title`: `{PREFIX} {PRIORITY}: {concise title}`
     (e.g., `BUG: P1: Login fails silently on Safari 18`)
   - `links`: related records found in step 5, inline
   - `body`: structured summary with Category, Priority, Description, Details,
     and Reporter context.

8. **Verify links & summarize** — Check every inline link result (`created` /
   `existing` succeed; repair `error` with `upsert_link`). Report the created
   record, links established, duplicates noted, and suggested next steps.

## When to Skip

If the description remains too vague after two rounds of follow-up questions,
create the record as `kind: "issue"`, `P3`, prefix `TRIAGE:`, noting in the
body that further clarification is needed.
