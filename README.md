# Quorum

A multi-tenant online voting API. Organizations create elections, accredit voters by email, and run time-boxed votes with live results. This repo is the API only; the frontend lives in its own repo.

- **What and why:** [docs/project.md](docs/project.md): features, data model, security rules, status, open decisions
- **How the code is organised:** [docs/architecture.md](docs/architecture.md)
- **How we build features:** [docs/process.md](docs/process.md)

## Requirements

- Node.js 20+
- pnpm
- MongoDB 7 running locally. On macOS with Homebrew:

    ```bash
    brew tap mongodb/brew
    brew install mongodb-community@7.0
    brew services start mongodb-community@7.0
    ```

- A Brevo API key, only needed to actually send login emails

## Getting started

```bash
pnpm install
cp .env.example .env   # then fill in the values
pnpm dev
```

The API listens on `http://localhost:3000/api`.

| Script       | What it does                                |
| ------------ | ------------------------------------------- |
| `pnpm dev`   | Compile in watch mode and restart on change |
| `pnpm build` | Install, clean and compile into `dist/`     |
| `pnpm start` | Run the compiled server from `dist/`        |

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
