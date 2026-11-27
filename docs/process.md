# Building a feature

How each phase or feature goes from an idea to merged, verified code. Work is tracked in **GitHub issues** on this repo. Skills named in `code` are Claude Code skills. How they reach GitHub is set in [agents/issue-tracker.md](agents/issue-tracker.md).

## Tracking on GitHub

| Thing                                      | On GitHub                                                                                                                                     |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Feature (a phase, or a feature inside one) | An issue labelled `feature` and one `area:*` label                                                                                            |
| Slice                                      | A **sub-issue** of the feature issue, with its own acceptance criteria and one `area:*` label. Blocking order uses native issue dependencies. |
| Backlog                                    | An open issue labelled `needs-triage` (see [agents/triage-labels.md](agents/triage-labels.md))                                                |
| Design                                     | The feature issue's description, written after grilling (step 1)                                                                              |
| ADR                                        | `docs/adr/NNNN-<decision>.md`                                                                                                                 |
| Done                                       | The issue is closed by the PR that `Fixes #n` it                                                                                              |

Area labels: `area:foundations`, `area:auth`, `area:organizations`, `area:sessions`, `area:accreditation`, `area:voting`, `area:results`, `area:ops`.

ADR numbers in `docs/adr/` are four digits, starting at `0001`.

## 1. Grill and design, then write it on the issue

No design text is written before the grilling.

- **Gather scope.** Fold related issues that will be designed and built together into one feature issue. Move work that stands apart into its own backlog issue.
- **Grill.** Run `grill-with-docs`, a relentless interview of the design.
- **Design.** Check the design against [architecture.md](architecture.md), [project.md](project.md) and the existing code.
- **Record.** Write what the grilling and design settle on the feature issue as a comment. Name any open questions the interview could not answer on the issue too.
- **Write the design into the issue description** once those questions are settled. The description replaces the candidate scope and is the spec for the feature. It states:
    - the problem, who it is for, and what is out of scope;
    - the design, checked against `docs/architecture.md`, with **exact numbers** (expiry windows, attempt limits, rate limits, retry counts, code lengths). "The architecture doc covers it" is not a decision;
    - the alternatives considered, and why each lost;
    - the effects on the data model, other modules, existing flows and API clients (the frontend repo);
    - open questions, and the proposed breakdown into slices.

Comments on the issue are the review. Nothing is sliced or built until the discussion has settled. Then:

1. If a choice has real alternatives and will outlive the feature, write an ADR.
2. Update `docs/project.md` (phases, open decisions) and `docs/architecture.md` if the design changes them.

## 2. Slice vertically

`to-tickets` splits the settled design on the feature issue into sub-issues of it.

- Each slice is a whole flow (route, validation, service, model, tests), independently reviewable.
- A slice is never a horizontal layer, such as "all the models" and then "all the services".
- Create the sub-issues only after the issue's slice breakdown is agreed.
- Each one gets its own acceptance criteria and one `area:*` label.

## 3. Build the slices on one feature branch

`implement` builds a slice and drives `tdd` internally. For a single behaviour, use `tdd` on its own.

- Create one branch for the feature as in [From issue to merged code](#from-issue-to-merged-code). Every slice is built on it, and the feature ships as **one PR to `main`**.
- Build slices **at the same time where they don't depend on each other**. The issue's slice breakdown says which ones must go first. Slices that touch the same files go one after another, never in parallel.
- Each slice lands as its own commits, so the PR can be read slice by slice.
- Review the diff yourself before committing.
- Slice issues close when the feature PR merges (`Fixes #n` for each one). The feature issue closes with them.
- Don't start a slice on a boundary that is still in question. Put findings from review on the issue.

## 4. Stop on an architectural smell

Use `improve-codebase-architecture` or `codebase-design` to find and design the fix, or `domain-modeling` if the real problem is a term or a decision.

1. Name what is overloaded, and why it will get worse.
2. Weigh real alternatives.
3. Record the decision as an ADR.
4. Fold the refactor into the in-flight work, with a clear brief on the issue.

## 5. Audit the whole feature

When all of a feature's slices are built on the feature branch, and before opening the PR, run `code-review`'s two-axis pass (standards and spec) over the whole feature, with fresh eyes and no investment in the code.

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

Until CI exists (phase 5), run `pnpm lint`, `pnpm typecheck` and `pnpm test` locally instead, and say so in the PR. Once it exists:

- Watch the CI run that the merge triggers until it is green.
- Check recent history for anything left unresolved.
- Every CI job sets `timeout-minutes`.

## From issue to merged code

1. **Branch** from the feature issue: `<issue-number>-<short-slug>`, for example `1-foundations`, based on `main`.
2. **Commit** in small steps, grouped by slice. Each message says why, not just what.
3. **Open one PR** to `main` with `gh pr create` once every slice is built, the audit is clean and the end-to-end run has passed. Put `Fixes #<n>` in the body for the feature issue and each slice issue. The PR description says what changed slice by slice, how it was tested, and anything a reviewer should look at closely.
4. **Before asking for review:** `npx tsc --noEmit -p .`, lint and tests pass locally, and the docs are updated in the same PR.
5. **Merge** once CI is green (until phase 5, once the local checks pass) and review is resolved.
