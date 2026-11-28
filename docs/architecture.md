# Architecture

Quorum is a single Express API written in TypeScript, backed by MongoDB through Mongoose. There is one process, one database, and no background workers. Keep it that way until a real need appears.

What we are building, and why, is in [project.md](project.md).

## Stack

| Concern                 | Choice                                     |
| ----------------------- | ------------------------------------------ |
| Runtime                 | Node.js, TypeScript (`strict`), CommonJS   |
| HTTP                    | Express 5                                  |
| Database                | MongoDB with Mongoose                      |
| Validation              | `class-validator` + `class-transformer`    |
| Auth                    | JWT in an httpOnly cookie, bcrypt hashes   |
| Email                   | Brevo transactional API, EJS templates     |
| Security headers / CORS | `helmet`, `cors`                           |
| Rate limiting           | `express-rate-limit` (memory store)        |
| Logging                 | `pino`, `pino-http`                        |
| Tests                   | Vitest, supertest, `mongodb-memory-server` |
| API reference           | OpenAPI 3.1 (`docs/openapi.yaml`)          |
| Package manager         | pnpm, `tsx` for the dev loop               |

## Folder layout

```text
src/
  index.ts            starts the HTTP server
  app.ts              builds the Express app: middleware, /api routes, error handler
  routes.ts           mounts each module's router under /api
  config/
    config.ts         the only place that reads process.env
    env.dto.ts        the shape of the environment, validated at start-up
    db.ts             connects Mongoose, requires a replica set
  modules/            one folder per feature
    <feature>/
      <feature>.routes.ts      URL + method -> middleware -> controller method
      <feature>.controller.ts  HTTP in, HTTP out
      <feature>.service.ts     business rules
      <feature>.model.ts       Mongoose schema, indexes, TS interface
      <feature>.dto.ts         request shapes, validated with class-validator
  dtos/               shapes shared by every module (ResponseDto)
  types/              global type augmentation (req.organization)
  utils/              cross-cutting pieces: auth guard, validator, errors, email,
                      logger, rate limits, secret helpers (crypto.ts), ObjectId params
test/                 Vitest tests mirroring src/; support/ holds the DB and sign-in helpers
templates/            EJS email templates
docs/                 project.md, architecture.md, process.md, openapi.yaml, agents/ (skill config),
                      adr/ (added as decisions are made)
```

A feature owns everything about itself inside its module folder. Code shared by two or more modules goes in `utils/` or `dtos/`.

## Request lifecycle

```text
request
  -> request id + pino-http logging, cors, helmet,
     json body parsing (2 MB on the two ballot-writing routes,
     100 kb everywhere else), cookie-parser                      (app.ts)
  -> /api router                                                 (routes.ts)
  -> module router                                               (<feature>.routes.ts)
       -> AuthGuard.authorise()         reads + verifies the JWT cookie, sets req.organization
       -> AuthGuard.ownsOrganization()  route param must be the signed-in org ("me" allowed)
       -> validateObjectId('name')      400 "Invalid name" unless the param is a 24-char hex id (after the guard, so "me" is resolved)
       -> Validator.validate(Dto)       400 on bad input, replaces req.body with the DTO instance
       -> controller method
            -> service method(s)
                 -> Mongoose model
  -> response: ResponseDto { status, message, data? }
  -> anything thrown -> errorHandler -> ResponseDto with status "error"
```

Unknown routes under `/api` throw `NotFoundException`.

- **Request ids:** an incoming `X-Request-Id` matching `[A-Za-z0-9_-]{1,64}` is kept, anything else is replaced by `crypto.randomUUID()`. It is echoed in the response header and is on every log line of the request (`request.log`, `request.id`).
- **Logging:** one `pino` logger (`utils/logger.ts`): JSON in production, `pino-pretty` in development, silent in tests, level from `LOG_LEVEL`. Request lines carry method, path (no query string), status, response time and requestId, never headers or bodies. Cookie, authorization and set-cookie headers and any `password`, `code`, `otp`, `token` or `secret` field are redacted. 5xx is logged at `error`, 4xx at `warn`, `/api/health` at `debug`. Use `request.log` in request code and the shared logger elsewhere; never `console.*`.
- **CORS:** only origins listed in `CORS_ORIGINS` get CORS headers (with credentials). Requests without an `Origin` pass.

## Layer rules

| Layer      | Does                                                                     | Must not                                        |
| ---------- | ------------------------------------------------------------------------ | ----------------------------------------------- |
| Route      | Wire a URL and method to middleware and one controller method            | Hold logic                                      |
| Controller | Read `req`, call the service, pick the status code, send a `ResponseDto` | Query the database or hold business rules       |
| Service    | Business rules, multi-step operations, throwing domain exceptions        | Touch `req`/`res` or anything else from Express |
| Model      | Schema, indexes, field-level validation, TS types                        | Hold behaviour beyond validation                |
| DTO        | Describe and validate one request shape                                  | Be used as a database type                      |

## Data access

Mongoose models are the data-access layer, and services call them directly. There is no repository layer.

Add one only for a real reuse case: a query or aggregation that two or more services need, such as tenant-scoped lookups or the results aggregation. Put it in the owning module as `<feature>.repository.ts`, and keep it free of business rules. Don't create a repository per model by default.

## Dependencies

Services are plain classes that get their dependencies through the constructor (for example `AuthService(emailService, organizationService)`). Each `*.routes.ts` file builds its own instances. There is no DI container.

Controller methods are **arrow-function properties** so they can be passed to Express directly without losing `this`:

```ts
getThing = async (req: Request, res: Response) => { ... }
```

## Errors

- Throw a class from `utils/exceptions.ts` (`BadRequestException`, `UnauthorizedException`, `ForbiddenException`, `NotFoundException`, `ConflictException`, `InternalServerException`). Express 5 forwards thrown errors and rejected promises to the error handler. No `try/catch` is needed just to call `next(err)`.
- The error handler sends the message and reason of these exceptions to the client.
- The error handler also maps a Mongoose `CastError` to `400 "Invalid id"`, an unparseable JSON body to `400 "Malformed JSON body"` and an oversized body to `413 "Request body too large"`.
- Any other error is logged at `error` with its stack and request id, and answered with a generic 500 `{ message: "Something went wrong", data: { requestId } }`. Internal details never leave the server.

## Responses

Every response body is a `ResponseDto`:

```json
{ "status": "success", "message": "Organization fetched successfully", "data": {} }
```

Errors use `"status": "error"`. A `204 No Content` response has no body.

## Authentication

Admin sign-in is a two-step, passwordless flow:

1. `POST /api/auth/login { email }`: if the organization exists, a 6-digit code (`generateOtp()`, `000000`–`999999`) is hashed with `hashSecret()`, stored in `LoginCode` with a 10-minute expiry, and emailed.
2. `POST /api/auth/login { email, code }`: the code is checked. A wrong code adds an attempt, and 5 wrong attempts burn it. A right code is deleted and a JWT `{ id, email }` is set as the httpOnly `organization-token` cookie (`sameSite: strict`, `secure` in production).

`POST /api/auth/login` is rate-limited: 20 requests per 15 minutes per IP (sending and verifying), and 5 code sends per hour per lower-cased email.

`AuthGuard.authorise()` protects routes that need a signed-in organization. `AuthGuard.ownsOrganization()` restricts `/:organizationId` routes to the caller's own organization. Tenant data (voting sessions, and later voters and ballots) has no organization in its URL: every query is filtered by `orgId: req.organization.id`, and another organization's record answers 404, as if it did not exist.

## Configuration

`src/config/config.ts` is the only file that reads `process.env`. Everything else imports the frozen `config` object. Every variable is listed in [`.env.example`](../.env.example).

- `loadConfig(env)` is a pure function: an `EnvDto` (class-validator) checks each variable, then cross-variable rules apply (what production requires, which email transport is allowed where). It throws a `ConfigError` listing **every** problem by variable name, never by value. Tests call it directly.
- Importing `config` runs it against `process.env` (plus `.env`, except under `NODE_ENV=test`). An invalid config prints the list and exits 1 before anything else starts.
- Production requires `MONGO_URI`, `JWT_SECRET` (at least 32 characters, not the example placeholder), `CORS_ORIGINS` and `EMAIL_TRANSPORT=brevo`.

## Start-up and shutdown

`app.ts` exports `createApp()`, which builds the Express app with no side effects. `index.ts` owns the process:

1. config is validated on import;
2. `connectDB()` connects (5 s server selection, no retry) and fails if the server is not a replica set, since transactions need one;
3. the server listens.

On SIGTERM or SIGINT it stops accepting connections, lets in-flight requests finish, disconnects MongoDB and exits 0. It force-exits with 1 after 10 s, or at once on a second signal. An unhandled rejection or uncaught exception runs the same shutdown with exit code 1.

`GET /api/health` is 200 `{ db: "up" }` while MongoDB is connected and 503 `{ db: "down" }` otherwise.

Locally, `pnpm db:up` runs MongoDB 8 in Docker as the single-node replica set `rs0` (see `docker-compose.yml`). Tests start their own in-memory replica set instead.

## Email

`EmailService.sendEmail({ to, subject, template, data })` renders `templates/<template>.ejs` and hands `{ to, subject, html }` to an `EmailTransport` chosen by `EMAIL_TRANSPORT`:

- `brevo` sends through the Brevo API (required in production);
- `memory` keeps an outbox that tests read (for example, login codes);
- `console` prints the email to the terminal, development only.

Add a new email by adding a template. Do not build HTML in code.

## Secrets

`utils/crypto.ts` is the only place secrets are generated or hashed. All randomness comes from `crypto.randomInt`.

| Helper                             | Produces                                                                                             |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `generateOtp()`                    | 6 digits, full range                                                                                 |
| `generateVoterPassword()`          | 12 characters from a 54-character alphabet without look-alikes (`0 O o 1 l I S Z`)                   |
| `generateSessionCode()`            | 8 Crockford Base32 characters as `XXXX-XXXX`. An identifier every voter is told, so it is not hashed |
| `hashSecret()` / `compareSecret()` | bcrypt at cost 10 (`BCRYPT_COST`), everywhere including tests                                        |
| `compareAgainstDummy()`            | a compare against a fixed hash, so a missing record costs as much as a wrong secret                  |

## Rate limiting

`utils/rate-limit.ts` wraps `express-rate-limit`. A limit hit throws `TooManyRequestsException` (429), so the error handler builds the body; the `RateLimit-*` (draft-7) and `Retry-After` headers are kept. Keys are `req.ip` (set `TRUST_PROXY` to the number of proxies in front of the API) or a function of the request.

- A global backstop of 300 requests per 5 minutes per IP covers `/api`, except `/api/health`. It is off in tests.
- The memory store counts per process. That is correct for one process only; scaling out needs a shared store (phase 5).
- Tests reset every limiter after each test (`resetRateLimits()`).

## Testing

`pnpm test` runs Vitest. Tests drive `createApp()` over HTTP with supertest. `useTestDatabase()` gives each test file its own one-node in-memory replica set (so transactions work), wipes collections, the email outbox and rate limits after each test. `EMAIL_TRANSPORT=memory` captures email, and `lastLoginCode()` / `signIn()` in `test/support/` sign in through the real flow. Tests never need Docker or send email.

## Voting sessions

`src/modules/voting-session/`. A session embeds its positions and candidates ([ADR 0002](adr/0002-embed-positions-and-candidates.md)), so every ballot write is one atomic document write.

- `status` (`upcoming`, `live`, `ended`) is computed from the dates on every read (`statusAt`) and never stored. `statusFilter` is the same rule as a Mongo filter.
- **State rules hold at write time.** A change is checked against the session as read, then written with `findOneAndUpdate` whose filter repeats the state (`statusFilter` at the moment of the write) and the version key (`__v`, incremented by every write). If the session went live, ended or was changed by someone else in between, nothing is written and the caller gets 409.
- `PUT .../positions` replaces the tree but keeps every `_id` the client sends back, because ballots refer to them.
- Writes are limited to 60 per 15 minutes per organization (keyed on `req.organization.id`).
- Deleting an organization deletes its sessions in the same MongoDB transaction (`mongoose.connection.transaction`), and is refused while one is live.

## API reference

`docs/openapi.yaml` is the hand-written OpenAPI 3.1 reference for every route. `GET /api/openapi.json` serves it, and in development Swagger UI is at `/api/docs` (helmet's CSP is relaxed on that path only; it is not mounted in any other environment).

`test/docs/openapi.test.ts` keeps it true: the document must validate, the routes in it must be exactly the routes Express serves, and real voting-session responses must match its schemas. **Adding or changing a route means changing `openapi.yaml` in the same change.**

## Adding a feature module

1. Create `src/modules/<feature>/` with `model`, `dto`, `service`, `controller`, `routes`. Copy the `organization` module's shape.
2. Put indexes and uniqueness rules in the model. Integrity rules belong in the database where possible.
3. Validate every request body with a DTO and `validator.validate(Dto)`.
4. Scope every query to the signed-in organization.
5. Mount the router in `src/routes.ts`, and add `validateObjectId(...)` for id params.
6. Write HTTP tests in `test/modules/<feature>/`.
7. Document the routes in `docs/openapi.yaml`.
8. Update the status table in [project.md](project.md).
