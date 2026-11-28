# CLAUDE.md

Quorum is a multi-tenant online voting API: organizations create elections, accredit voters by email, and run time-boxed votes with live results. This repo is the API only; the frontend is a separate repo.

Read before changing code:

- [docs/project.md](docs/project.md): what we're building, the data model, the **security rules** (requirements, not suggestions), status and open decisions.
- [docs/architecture.md](docs/architecture.md): folder layout, layer rules, errors, auth, how to add a module.
- [docs/process.md](docs/process.md): how every feature is built: grill, design on the issue, vertical slices on one feature branch, one PR, audit, end-to-end check. Follow it for any feature or phase work.

## Commands

- `pnpm install`: install dependencies
- `pnpm db:up` / `pnpm db:down`: start or stop the local MongoDB replica set (Docker)
- `pnpm dev`: run the API with `tsx watch` (needs `pnpm db:up` first)
- `pnpm build`: clean build of `src/` into `dist/`
- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`: run all four before saying a change is done. Until CI exists (phase 5), they are the gate.

## Conventions

- One folder per feature under `src/modules/<feature>/`: `routes`, `controller`, `service`, `model`, `dto`. Copy the `organization` module.
- No repository layer: services use Mongoose models directly. Add a `<feature>.repository.ts` only for queries that several services reuse.
- Controllers: arrow-function properties, no database access, always respond with `ResponseDto`.
- Services: business rules only, nothing from Express. Throw exceptions from `src/utils/exceptions.ts`. Don't `try/catch` just to forward errors; Express 5 does that.
- Validate every request body with a `class-validator` DTO through `validator.validate(Dto)`.
- Read env vars only in `src/config/config.ts`. Add new ones to `.env.example` too.
- Every query on tenant data is scoped to `req.organization.id`.
- Secrets (passwords, OTPs, session codes) come from `crypto`, are stored as bcrypt hashes, are never logged, and are never returned.
- Uniqueness and one-vote rules are enforced with database indexes, not only service checks.
- Emails are EJS templates in `templates/`, sent with `EmailService`.

## Keep the docs true

When a change affects what's built or how it's built, update `docs/project.md` (status table, open decisions) or `docs/architecture.md` in the same change. This repo is the only source of truth. Don't link to external docs.

## Don't

- Commit `.env` or real credentials.
- Send real emails from tests or scripts. Stub `EmailService`.
- Use `Math.random` for anything secret.

## Agent skills

### Issue tracker

Issues, design discussions and slices live in this repo's GitHub issues, worked with `gh`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `CONTEXT.md` and `docs/adr/` at the repo root, created as terms and decisions get settled. See `docs/agents/domain.md`.
