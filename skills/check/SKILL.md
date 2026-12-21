---
name: check
description: >-
  Find Reqall specs with no linked implementation or test, work that implements
  nothing, and open specs that look finished, then propose and apply fixes the
  evidence supports. Use ONLY when the user explicitly asks to check Reqall
  links or spec coverage for the current project.
disable-model-invocation: true
---

# Check Links

Are this project's specs, work and tests connected? Reqall `check_project`
reports the gaps. This skill decides what each one means and, with the user's
agreement, fixes what the evidence supports.

`review` walks through open records. `check` looks at links.

A gap is a missing link: nothing is stored, and the gap disappears when the
link is added. **A pass means someone linked the records.** It does not mean
the implementation is correct or complete, or that a test was run and passed.

Follow the Project Identity, Session Attribution
(`session_id="agy:<conversationId>"` on `remember`, `reconcile`,
`upsert_record`, `upsert_link`, and `delete_link` when supported by schema),
Automatic Redaction, and Duplicate Check rules in `rules/AGENTS.md`.

## What counts as evidence

`check_project` counts an `implements` or `tests` link into a spec only when
the record it comes from is evidence:

| Kind | Counts when |
|------|-------------|
| `todo`, `issue` | `resolved` (anything else is planned or abandoned) |
| `arch` | `resolved` or `active` |
| `work` | any status |
| `info`, `proc`, `test` | any status except `inactive` |
| `spec` | never: specs use `implements` among themselves as a hierarchy |

A test counts when it `tests` the spec, or `tests` a record that `implements`
the spec. One step only.

Specs that are `resolved` or `active` are checked. A cancelled spec is
`inactive` and a superseded one is `archived`; neither is checked.

## Steps

1. **Identify the project** — Preserve an explicit project argument or the
   authoritative hook binding. If neither `reconcile` nor `check_project` is
   offered, the server is older: say so and stop. Do not rebuild the check from
   `list_records` and `list_links`. Call `upsert_project` only if an older
   server requires `project_id`.

2. **Run the check** — Call Reqall `reconcile` with `project_name` (omitting
   `links` and `status_updates` for a read-only audit; fall back to
   `check_project` on older servers). If the user named a rule
   (`spec_implemented`, `spec_tested`, `spec_unblocked`, `work_implements`,
   `spec_open_implemented`), pass it as `rule`. Show the counts per rule.
   Results cover only records you can read, so another reader of a shared
   project may see different gaps. If you know the user cannot write to the
   project (it is shared as view-only, it is someone else's public project, or
   there is no active plan), report the findings and stop here. If a write is
   refused for that reason later, stop and report; do not retry.

3. **Group the findings by record** — One spec can appear under several rules.
   Take up to 10 records, `should` rules before `info` rules, and say how many
   are left for another run. Compare each finding with the spec's `blocked_by`:
   call `get_record` on each blocker, and when `blocked_by_total` is larger
   than the list, page through `list_links` (`direction: "incoming"`,
   `relationship: "blocks"`). Skip a finding that an open blocker already names
   and say it is tracked, but keep the spec's other findings: a tracked missing
   implementation does not cover a missing test.

4. **Investigate each one** — Read the record (`get_record`) and its links
   (`list_links`), search the project (`search`), and look at the repository:
   commits, pull requests, test files.

5. **Choose an action for each finding** — One record may need more than one.

   | What you find | What to do |
   |---------------|------------|
   | A record already describes the work or the test | Add the link from that record. Link a test to the spec or to a lasting record, not to a `work` log: SLEEP removes logs |
   | There is proof but no record (a commit, a pull request, a test file) | Create a `todo` (`resolved`) or a `test` that names the proof, with the link |
   | The kind or status is wrong | Correct the record |
   | A blocker is only a follow-up | Add a `related` link, then delete the `blocks` link |
   | The spec was cancelled or superseded | Set it to `inactive`, or to `archived` with a `related` link to its replacement |
   | An open spec is finished (`spec_open_implemented`) | Set it to `resolved`, if the user treats specs that way |
   | The work or the test does not exist | Create an `open` todo that `blocks` the spec and names the gap |
   | Nothing is wrong, or it is unclear | Leave it and say why |

6. **Show the proposed changes and ask once before writing** — For each: the
   evidence, the project it will be written to, and who can read that project.
   Apply only what the user agrees to. A declined proposal is left alone and
   reported as declined.

7. **Write, then check every result** — Use `remember` (or `upsert_record`)
   with inline `links` for new records; use `reconcile` (passing confirmed
   `links` and `status_updates`) to connect existing records, update statuses,
   and re-check the project in one call (falling back to `upsert_link` and
   `upsert_record` on older servers); `delete_link` only for a `blocks` link
   the user agreed to replace. Pass `session_id="agy:<conversationId>"` when
   the tool schema lists it. A create can come back as a duplicate candidate
   (see Duplicate check in `rules/AGENTS.md`), and a saved record or reconcile
   batch can have a failed link: every link reports `created`, `existing` or
   `error`. Repair an `error` with `reconcile` or `upsert_link`, never by
   creating the record again. Fix or report each one; never assume.

8. **Report before and after** — Compare the post-reconciliation rule counts
   (from `reconcile`, or a follow-up `check_project` if new records were
   created after `reconcile`), naming every link added, every record created
   or changed, and everything that was declined, skipped as tracked, or failed.

## Guardrails

- **Do not add a link to make the check pass.** Every new link must name what
  supports it: a commit, a pull request, a test file or a recorded run. "The
  tests pass" is not evidence that this spec is tested. A list that never
  reaches zero is expected.
- **Do not move private evidence into a wider audience.** If the proof is in a
  private project or repository and the spec is shared or public, do not
  describe it in a record there unless the user approves that disclosure. A
  link alone reveals nothing: it is shown only to someone who can read both
  ends.
- **A status change is not evidence.** Do not resolve a spec because the user
  says the work is done; link the record that shows it.
- **A real gap stays visible.** An open todo that `blocks` the spec keeps the
  spec flagged as blocked. That is intended: it is not finished. Resolving the
  todo clears it.
- **Never delete a record here.** The only deletion is a `blocks` link the user
  agreed to replace with `related`.
