---
name: dream
description: >-
  Review a diverse sample of Reqall project memory and generate practical
  improvements, counterfactuals, and speculative leaps as dream records. Use
  ONLY when the user explicitly asks to dream on a project.
disable-model-invocation: true
---

# Dream — Generative Memory Review

Review a diverse cross-section of this project's memory and generate 3–6
proposals spanning practical improvements, counterfactual end-states, and wild,
almost-hallucinatory leaps. Dreams are saved as `dream` records (excluded from
normal search, recall, and listing by default) and later reviewed in SLEEP.

Follow the Project Identity, Session Attribution
(`session_id="agy:<conversationId>"` on `upsert_record` and `upsert_link` when
supported by schema), Automatic Redaction, and inline link rules in
`rules/AGENTS.md`.

## Steps

1. **Sample the project** — Preserve an explicit project argument or the
   authoritative hook binding. Call Reqall `dream_sample` with `project_name`,
   plus `prompt` if the user supplied a seed topic or question, and
   `include_other_projects: true` **only** if the user explicitly asked for
   cross-project wildcards (default is `false`, and the server skips it on
   shared or public targets). Do **not** call `upsert_project` first —
   `dream_sample` resolves without creating a project. If `dream_sample` is not
   offered, the server is older: say so and stop. Do not rebuild a sample from
   `list_records`.

2. **Check minimum memory** — If `stats.project_record_count < 3`, say there
   isn't enough project memory to dream on yet and stop.

3. **Inspect the sample and verify truncated sources** — Read every sampled
   record, its `sample_reason`, its 1-hop `links`, and `existing_dreams`. Avoid
   repeating anything already in `existing_dreams` or tracked as a linked
   `todo` or `issue`. **Before claiming a contradiction, proposing an edit, or
   citing details from a shortened excerpt on any record with
   `body_truncated: true`, call `get_record` on it first.**

4. **Generate 3–6 dreams across two tiers**:
   - **Practical (`DREAM:` prefix, 2–4 records):**
     - Stale or contradicting memory: a live `arch` or `spec` conflicting with
       an open `issue` or newer `proc`, with a concrete proposed update.
     - Counterfactual end-state: simulate *"what does the system look or behave
       like once this `todo` or `issue` is resolved?"* and name the follow-on
       simplification or capability.
     - Missing synthesis: an `orphan` + `hub`, or `proc` + `spec`, that imply a
       cleaner abstraction or missing invariant.
   - **Speculative / liminal (`WILD:` prefix, 1–2 records):**
     - Assumption inversion: invert a core assumption in a sampled `arch`/`spec`.
     - Unexpected collision: fuse two unrelated sampled records (or a
       `cross_project` wildcard) into a novel feature or architecture jump.
     - Constraint removal: imagine the biggest recurring bottleneck in the
       sample vanished — what would you build instead?
     - Even wild dreams must cite the exact sampled record IDs that sparked
       them and state *what would have to be true* for the idea to work.

5. **Save or display** — Check `project.can_write`:
   - If `project.can_write` is `true`: auto-save each dream via `upsert_record`
     with `project_id: project.id` (when the tool schema lists `project_name`,
     pass `project_name: project.name` with it), `kind: "dream"`, `status: "open"`,
     `title` (`DREAM: ...` or `WILD: ...`), a concise structured `body`
     (`Sparked by`, `Proposal`, `Why it matters`, and for `WILD:` `What would
     have to be true`), inline `links` using `relationship: "related"` to each
     inspiring record with `linkable: true` (cite any non-linkable inspirations
     in the body text instead), and `session_id="agy:<conversationId>"` when
     the schema lists it.
   - **Duplicate handling for dreams:** if `upsert_record` returns
     `action: "deduplicated"`, treat it as already saved. If it fails with code
     `duplicate_candidate`, **skip saving that dream** (do **not** pass
     `allow_duplicate: true` and do not overwrite the existing dream) and note
     which existing record it matched.
   - **Check inline link results:** every inline link reports `created`,
     `existing`, or `error`. Repair an `error` with `upsert_link` (never by
     creating the record again) and report any unresolved error.
   - If `project.can_write` is `false`: present the dreams directly in your
     reply without calling `upsert_record` and note that the project is
     read-only (or writes are disabled).

6. **Report** — Summarize sampled counts (by `sample_reason`, seed prompt if
   used, and whether cross-project wildcards were skipped), list every saved
   (or displayed) dream with its ID, tier, title, and inspiring source IDs, and
   note any skipped duplicates or link errors.

## Guardrails

- **Never mutate non-`dream` records during `dream`.** Propose updates as
  `dream` records linked `related` to the target.
- **Only use `related` links** from a `dream` (the server rejects `implements`,
  `tests`, `blocks`, and `parent` on dreams).
- **Never pull private material into a shared or public project.** Cross-project
  wildcards are off by default and never used on shared/public targets.
- **No fabricated record IDs.** Cite only IDs returned by `dream_sample` or
  verified via `get_record`.
