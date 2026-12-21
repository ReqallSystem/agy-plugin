---
name: intend
description: >-
  Record agreed intent (a single spec or arch record plus inline links) in
  Reqall before starting non-trivial work. Use after a plan artifact is
  approved or when the user confirms a specific non-trivial change, before
  making the first edit.
---

# Record Intent

Write down *what is to be* before doing it. A `spec` (new behavior) or `arch`
(structural decision) record created here is the yardstick the `persist` skill
later measures the session's work against: fulfilled intent gets a
`work --implements--> spec` link; unfulfilled intent gets a blocking todo.

This is deliberately small: at most two write calls, usually one. Follow the
Project Identity, Session Attribution (`session_id="agy:<conversationId>"`),
Automatic Redaction, and Duplicate Check rules in `rules/AGENTS.md`.

## When to Run

Run only when **both** hold:

1. The work introduces new behavior, a contract, or a structural decision —
   not a chore, a typo, a single-file fix, a question, or chat.
2. The scope is agreed — an implementation plan artifact (`implementation_plan.md`)
   was approved, or the user confirmed an approach or asked for a specific change.

If either fails, do nothing and say nothing. Over-recording intent creates spec
inflation, which is worse than a missing record.

## Steps

1. **Identify the project** — Preserve the hook-provided `project_name` or
   explicit argument. Call Reqall `upsert_project` with that exact name to get
   `project_id`.

2. **Search first** — Call Reqall `recall` (when offered; otherwise `search`
   with `include_body: true` when supported) with a one-sentence description of
   the intended change, `project_name` set, and `kind: "spec"` or `"arch"` as
   appropriate (or omit kind). Call `get_record` on the best hit if the body
   was truncated or absent, or to register an existing spec as consulted intent.

3. **Prefer existing over new**
   - An existing spec/arch already describes this intent → call `get_record` on
     it (required so the tracker registers it as consulted intent for `persist`).
     Then **update it** via `remember` (when offered; otherwise `upsert_record`,
     passing its `id`) only if the agreed scope adds something; otherwise leave
     it as is.
   - No match → **create one record** via `remember` (when offered; otherwise
     `upsert_record`, passing `project_name` or `project_id` after step 1
     ensures the project exists):
     - `kind: "spec"`, `status: "open"` for new or changed behavior. Title
       prefix by area: `SPEC:`, `API:`, `AUTH:`, `DATA:`, `UI:`.
     - `kind: "arch"`, `status: "open"` for a structural decision the work will
       realize. Title prefix `ARCH:`.
     - `body`: what will exist when the work is done, why, the agreed approach
       (including the plan summary if there is one), acceptance criteria, and
       explicit non-goals. Write for future semantic search, not for this
       session. Reference any issue or ticket number.
     - `links`: pass relationships from step 4 **inline on this same call**
       (`remember` also accepts semantic/inverse labels like `implemented_by`,
       `tested_by`, `blocked_by`, `contains`, `part_of`). Fall back to
       `upsert_link` only when the schema lacks `links` or when linking two
       existing records.

4. **Link** — For each related record found in step 2 (inline via `links` where
   possible, else `upsert_link`):
   - new spec is a `parent` of, or `related` to, an existing broader spec
   - new spec `implements` an existing arch decision
   - existing open issue/todo is `related` to the intent it motivated
   - if the task changes tracked behavior, call `implications` (when offered;
     otherwise `impact` with `direction: "semantic"` when supported) on the
     existing record and link anything downstream that this work touches as
     `related`

5. **Check link results** — Every inline link reports `created`, `existing`, or
   `error`. Repair any `error` with `reconcile` or `upsert_link` between the
   two existing records; never re-upsert the spec without its `id`. Confirm
   with `list_links` when ambiguous.

6. **Report in one line** — `"Intent: #<id> <kind> <title> (created|updated|existing), linked to #a, #b."` Then start the work.

## Do Not

- Make a separate `upsert_link` call for a link you could pass inline on
  `remember` / `upsert_record`.
- Create a record for work without agreed scope yet — ask, or wait for the plan
  to be approved.
- Create more than one spec/arch per task. Sub-scopes belong in the body.
- Create `work`, `todo`, or `issue` records here — `persist` and `document`
  handle outcomes.
- Duplicate an existing spec because its wording differs. Update or link.
