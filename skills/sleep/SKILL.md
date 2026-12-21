---
name: sleep
description: >-
  Compress Reqall project memory by consolidating, splitting, compacting,
  skipping, crosslinking, and reviewing work logs and dreams. Use ONLY when
  the user explicitly asks to run Reqall SLEEP or compress project memory.
disable-model-invocation: true
---

# SLEEP — Compress Project Memory

**Goal:** Preserve **knowledge** in a **minimal number of short, non-redundant
records**. User invoked sleep → rewrite and delete are expected. Compression is
the point. Knowledge = decisions, outcomes, constraints, IDs, contracts — not
session prose.

Ops (fixed names): `consolidate` · `split` · `compact` · `skip` · `crosslink` ·
`promote` · `discard` · `keep_dream`

Rate-limited ~once per 24h per project. **Modest progress is success** — do not
boil the ocean. Follow the Project Identity and Session Attribution
(`session_id="agy:<conversationId>"` on `sleep_apply` when supported by schema)
rules in `rules/AGENTS.md`.

## Decision Table

| Signal | Action |
|--------|--------|
| Server cluster of highly similar resolved/archived | **consolidate** → one terse record; **sources deleted** |
| Isolated resolved/archived; durable but verbose/redundant | **compact** |
| Isolated resolved/archived; pure noise (ack, empty, no durable fact) | **skip** |
| Active/open; 2+ clearly separable topics | **split** (original deleted by apply) |
| Active/open; single topic, already clear | leave (no op) |
| Cross-project pair; same concept, discovery-useful | **crosslink** |
| Cross-project pair; superficial token overlap | omit |
| `work_review`: unique durable information after comparison | **promote** → supported durable kind(s); the work log is deleted |
| `work_review`: no unique durable information after comparison | **discard** only after preserving useful relationships |
| `dream_review`: actionable idea worth tracking | **promote** → lasting kind (strip `DREAM:`/`WILD:`; confirm before `spec`/`arch`); dream is deleted |
| `dream_review`: promising idea not ready for action yet | **keep_dream** → sets `status: active` in place (leaves review queue) |
| `dream_review`: stale, moot, or already covered | **discard** → deletes the dream |
| Candidate unclear / not obvious | **omit this pass** (not a full-run refuse) |

`promote` / `discard` apply to `kind: work` and `kind: dream`. `keep_dream`
applies only to `kind: dream`. Never emit `work` or `dream` from consolidate,
split, or promote.

## WORK review policy

Use host equivalents of the tool names below, and only advertised operations/kinds.
If the required reads or operations are unavailable, omit the candidate this pass.

1. Read each WORK log with `get_record`, paginate incoming/outgoing `list_links`,
   and read linked ARCH/SPEC and other durable records. Use project-scoped `search`
   to find existing intent and knowledge, especially when links are missing.
2. **Alignment is not redundancy.** Preserve unique implementation constraints,
   regression fixes, test evidence, outcomes, and remaining limitations even when
   the work followed its spec. Use `promote` into appropriate durable kinds.
3. **Discard only after comparison shows no unique durable information.** Identify
   the surviving records that cover useful content; a knowledge-free log needs none.
   Preserve useful relationships on durable records before discarding: `discard`
   deletes the log's links too. If coverage or relationship meaning is unclear, omit.
4. Preserve an evidence-backed unresolved deviation as a linked `issue`, separating
   expected behavior, observed behavior, and uncertainty about the cause. The
   implementation or the spec may be wrong. Do not automatically rewrite ARCH/SPEC.
5. **Missing links do not prove new requirements.** Reuse intent found by search.
   Promote a novel fact to `info` (or another fitting durable kind); use `spec` only
   for confirmed requirements, never to turn an unapproved proposal into a decision.
6. **Leave ambiguous cases unchanged.** Preserve historical qualifications: dated
   test results and past PR state are not current deployment/runtime guarantees.
7. Before apply, snapshot source records/links and re-read touched records for drift.
   After apply, inspect every result, read back outputs and surviving links, and
   verify deleted sources return structured not-found. Link a new issue to its
   relevant intent with `upsert_link` if needed, then verify. Repair only confirmed
   missing edges. Never replay a destructive batch after an ambiguous response.

## DREAM review policy

If `dream_review` is absent from `sleep_candidates` or `keep_dream` is not
offered by `sleep_apply`, the server predates dream review: skip this section
and continue with the rest of SLEEP.

1. Read each dream with `get_record`, inspect its `related` links with
   `list_links`, and read the linked records before deciding.
2. **Promote actionable ideas** into lasting kinds (`todo`, `issue`, `info`,
   `proc`, `test`, or — only with explicit user confirmation — `spec`/`arch`).
   Strip `DREAM:` / `WILD:` prefixes, use the target kind's standard prefix and
   not-yet-done status (`open`, or `active` for `info`/`proc`), and drop
   speculative scaffolding. **Never promote a dream to `spec`
   or `arch` without explicit user confirmation** — a dream is not an
   approved requirement or decision.
3. **Keep promising dreams** with `keep_dream` when an idea is worth revisiting
   but not ready for action; it marks the dream `active` in place so it leaves
   the `dream_review` queue.
4. **Discard stale, moot, or duplicate dreams** with `discard` when already
   covered or invalidated by current records.
5. Leave unclear dreams unchanged (omit this pass).

## Steps

1. **Identify the project** — Preserve an explicit SLEEP target argument or the
   authoritative hook binding. Call Reqall `upsert_project` with that exact
   name to get `project_id`.
2. **Candidates** — Call `sleep_candidates` with `project_id`. If rate-limited,
   report next eligible time and stop.
3. **Summary** — Report counts: consolidate clusters, compact/skip pool, split,
   crosslink, `work_review`, `dream_review` (when present). If empty →
   `"No eligible candidates this pass."`
4. **Select ops** — Apply the decision table, WORK review policy, and DREAM
   review policy above. Prefer obvious wins; small batch is fine. Bodies: terse,
   non-redundant.
   - **consolidate** — `kind: "arch"`, `status: "resolved"`; best title; keep
     knowledge from all members; wording is disposable.
   - **compact** — same id; leaner form.
   - **split** — focused sub-records; kind/status fit each topic.
   - **crosslink** — only when useful for discovery.
   - **promote** — preserve unique durable knowledge and evidence (or an
     actionable dream idea, stripping `DREAM:`/`WILD:`); drop prose. Confirm
     before promoting a dream to `spec` or `arch`.
   - **keep_dream** — mark a promising dream `active` in place so it leaves
     future `dream_review` passes.
   - **discard** — for `work`, only after the comparison and relationship checks
     above; for `dream`, when stale, moot, or already covered.
5. **Apply** — One `sleep_apply` call with the batch (and `session_id` if
   supported by schema). No per-op confirmation, except before promoting a
   dream to `spec` or `arch`.
6. **Verify** — Inspect every apply result for partial failures; never retry a
   destructive batch after an ambiguous response.
7. **Report** — consolidated / compacted / split / crosslinked / skipped /
   promoted / kept_dreams / discarded / errors. If candidates were capped, note
   to run again later.

## Rules

- Knowledge ≠ wording. Prose is disposable; durable facts are not; dreams are
  not yet knowledge.
- **consolidate** always deletes sources; **promote** and **discard** delete
  the source work log or dream; **keep_dream** keeps the dream as `active`. Do
  not keep originals on consolidate/promote/discard.
- Do not ask whether rewrite/delete is OK — the user explicitly ran SLEEP —
  except before promoting a dream to `spec` or `arch`, which requires
  confirmation.
- Unclear candidate → omit; do not invent merges or splits.
