# Building a feature

How each phase or feature goes from an idea to merged, verified code. Work is tracked in **GitHub issues** on this repo. Skills named in `code` are Claude Code skills. How they reach GitHub is set in [agents/issue-tracker.md](agents/issue-tracker.md).

## Tracking on GitHub

| Thing | On GitHub |
|---|---|
| Feature (a phase, or a feature inside one) | An issue labelled `feature` and one `area:*` label |
| Slice | A **sub-issue** of the feature issue, with its own acceptance criteria and one `area:*` label. Blocking order uses native issue dependencies. |
| Backlog | An open issue labelled `needs-triage` (see [agents/triage-labels.md](agents/triage-labels.md)) |
| RFC | A pull request adding `docs/rfcs/NNNN-<feature>.md`, linked from the feature issue |
| ADR | `docs/adr/NNNN-<decision>.md` |
| Done | The issue is closed by the PR that `Fixes #n` it |

Area labels: `area:foundations`, `area:auth`, `area:organizations`, `area:sessions`, `area:accreditation`, `area:voting`, `area:results`, `area:ops`.

Numbers in `docs/rfcs/` and `docs/adr/` are four digits, starting at `0001`, one sequence each.

## 1. Grill and design, then write the RFC

No RFC text is written first.

- **Gather scope.** Fold related issues that will be designed and built together into one feature issue. Move work that stands apart into its own backlog issue.
- **Grill.** Run `grill-with-docs`, a relentless interview of the design.
- **Design.** Check the design against [architecture.md](architecture.md), [project.md](project.md) and the existing code.
- **Record.** Write what the grilling and design settle on the feature issue as a comment. Name any open questions the interview could not answer on the issue too.
- **Write the RFC** only when those questions are settled. `to-spec` turns the settled design into it.

The RFC is a pull request that adds `docs/rfcs/NNNN-<feature>.md`, titled "RFC: <feature>", with a link from the feature issue. Line comments on the PR are the review. It states:

- the problem, who it is for, and what is out of scope;
- the proposed design, checked against `docs/architecture.md`, with **exact numbers** (expiry windows, attempt limits, rate limits, retry counts, code lengths). "The architecture doc covers it" is not a decision;
- the alternatives considered, and why each lost;
- the effects on the data model, other modules, existing flows and API clients (the frontend repo);
- open questions, and the proposed breakdown into slices.

Nothing is sliced or built until the RFC has been reviewed and the discussion has settled. When it is accepted:

1. Merge the RFC PR. The RFC stays in the repo as the record of the discussion.
2. Say so on the feature issue, and put a short version of the settled design in the issue description, linking the RFC.
3. If a choice has real alternatives and will outlive the feature, write an ADR as well.
4. Update `docs/project.md` (phases, open decisions) and `docs/architecture.md` if the design changes them.

## 2. Slice vertically

`to-tickets` splits an accepted RFC into sub-issues of the feature issue.

- Each slice is a whole flow (route, validation, service, model, tests), independently reviewable.
- A slice is never a horizontal layer, such as "all the models" and then "all the services".
- Create the sub-issues only after the RFC's breakdown is agreed.
- Each one gets its own acceptance criteria and one `area:*` label.

## 3. One slice at a time, as a stack of PRs

`implement` builds a slice and drives `tdd` internally. For a single behaviour, use `tdd` on its own.

- Branch and open the PR as in [From issue to merged code](#from-issue-to-merged-code), with `Fixes #n` for the slice.
- Stack each slice's branch on the previous slice's branch. Never let unreviewed work pile up on one long-lived branch. Each PR stays small enough to review on its own.
- Review the diff yourself before committing.
- A slice's issue closes when its PR merges. The feature issue is closed by hand when the last slice lands.
- Don't start the next slice on a boundary that is still in question. Put findings from review on the issue.

## 4. Stop on an architectural smell

Use `improve-codebase-architecture` or `codebase-design` to find and design the fix, or `domain-modeling` if the real problem is a term or a decision.

1. Name what is overloaded, and why it will get worse.
2. Weigh real alternatives.
3. Record the decision as an ADR.
4. Fold the refactor into the in-flight work, with a clear brief on the issue.

## 5. Audit the whole feature

When all of a feature's slices are merged, run `code-review`'s two-axis pass (standards and spec) over the whole feature, with fresh eyes and no investment in the code.

- Verify every finding yourself before acting on it.
- Fix Critical findings first, each with a test for the gap.

## 6. Housekeeping

Before calling the feature done, remove or fix:

- comments that restate the code, or that point at an issue instead of giving the reason;
- integration spec files that cover several unrelated flows;
- decisions that exist only in a PR or a comment. Move them into `docs/`.

## 7. Run it end to end

Run the feature against a fresh environment with real HTTP requests:

- **Locally**, with `e2e-test-local`.
- **Against staging**, with `e2e-test-remote`, once a staging environment exists (phase 5).

Use fake providers (a stubbed `EmailService`) unless the real ones already work, and say what was skipped.

## 8. After merging to `main`

- Watch the CI run that the merge triggers until it is green.
- Check recent history for anything left unresolved.
- Every CI job sets `timeout-minutes`.

## From issue to merged code

1. **Branch** from the issue: `<issue-number>-<short-slug>`, for example `14-create-session`. Base it on `main`, or on the previous slice's branch when stacking.
2. **Commit** in small steps. Each message says why, not just what.
3. **Open the PR** with `gh pr create`. Use the stack's parent branch as its base, and put `Fixes #<n>` in the body. The PR description says what changed, how it was tested, and anything a reviewer should look at closely.
4. **Before asking for review:** `npx tsc --noEmit -p .`, lint and tests pass locally, and the docs are updated in the same PR.
5. **Merge** once CI is green and review is resolved. When a parent PR in a stack merges, retarget the next PR to `main`, and rebase it if needed (`git rebase --onto main <old-parent-branch>`).
