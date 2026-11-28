# Quorum

A multi-tenant online voting API. Organizations create elections, accredit voters by email, and run time-boxed votes with live results. This repo is the API only; the frontend lives in its own repo.

- **What and why:** [docs/project.md](docs/project.md): features, data model, security rules, status, open decisions
- **How the code is organised:** [docs/architecture.md](docs/architecture.md)
- **How we build features:** [docs/process.md](docs/process.md)

## Requirements

- Node.js 22 (see `.nvmrc`)
- pnpm
- Docker, for the local MongoDB replica set
- A Brevo API key, only needed to actually send email (otherwise use `EMAIL_TRANSPORT=console` in development)

## Getting started

```bash
pnpm install
cp .env.example .env   # then fill in the values
pnpm db:up             # MongoDB 8 as a single-node replica set on 127.0.0.1:27017
pnpm dev
```

If something else already listens on 27017 (for example a Homebrew `mongod`), stop it, or run `MONGO_PORT=27018 pnpm db:up` and use port 27018 in `MONGO_URI`.

The API listens on `http://localhost:3000/api`.

| Script           | What it does                                             |
| ---------------- | -------------------------------------------------------- |
| `pnpm dev`       | Run the API with `tsx`, restarting on change             |
| `pnpm build`     | Clean and compile `src/` into `dist/`                    |
| `pnpm start`     | Run the compiled server from `dist/`                     |
| `pnpm typecheck` | Type-check `src/` and `test/`                            |
| `pnpm lint`      | ESLint (type-checked rules)                              |
| `pnpm format`    | Format with Prettier (`format:check` only checks)        |
| `pnpm test`      | Run the tests once (`test:watch` re-runs on change)      |
| `pnpm db:up`     | Start the local MongoDB replica set and wait until ready |
| `pnpm db:down`   | Stop it (data is kept in a Docker volume)                |

Tests start their own in-memory MongoDB replica set and never need Docker or send email.

## API at a glance

| Method | Path                              | Auth      | Purpose                                                            |
| ------ | --------------------------------- | --------- | ------------------------------------------------------------------ |
| POST   | `/api/organizations`              | none      | Register an organization                                           |
| POST   | `/api/auth/login`                 | none      | `{ email }` sends a code; `{ email, code }` signs in (sets cookie) |
| POST   | `/api/auth/logout`                | signed in | Clear the session cookie                                           |
| GET    | `/api/organizations/:id` or `/me` | owner     | Fetch your organization                                            |
| PUT    | `/api/organizations/:id` or `/me` | owner     | Update name or description                                         |
| DELETE | `/api/organizations/:id` or `/me` | owner     | Delete your organization                                           |

All responses look like `{ "status": "success" | "error", "message": "...", "data": ... }`.
