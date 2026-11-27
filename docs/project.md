# Project definition

This file says **what** we are building and **why**. [architecture.md](architecture.md) says **how** the code is organised. If the two disagree, fix whichever one is wrong in the same change.

## Overview

Quorum is a general-purpose online voting platform. Any organization (a student union, an association, a club) can:

1. create an election,
2. accredit its voters by email,
3. run a time-boxed vote,
4. watch the results come in on a live page.

This repo is the **API only**. The web pages (live results, voting, accreditation) are built in a separate frontend repo that calls this API.

It is multi-tenant. Each organization owns its voting sessions. Each session has positions, candidates and a list of accredited voters. It is built with organizations like MSSN UI in mind, but it is not tied to any one of them.

An election platform is judged on trust. The [security rules](#security-rules-and-integrity-constraints) below are requirements, not polish.

## Core features

| Feature         | What it does                                                                                                   | Notes                                                     |
| --------------- | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Organizations   | Register an organization with a name, email and optional description. Admins sign in by emailed one-time code. | The organization is the tenant that owns everything else. |
| Voting sessions | Define an election: title, description, positions, candidates, start and end time, `allowAll` flag.            | Generates the session code voters use to enter.           |
| Accreditation   | Add voters to a session and issue their credentials by email.                                                  | Flow below.                                               |
| Voting          | An accredited voter picks one candidate per position.                                                          | Only open between the session's start and end.            |
| Live results    | Serves results for a session as votes come in, for the frontend's live page.                                   | Visibility rules are an open decision.                    |

## Accreditation and voting flow

1. An organization admin signs in with a one-time code (OTP) sent to the organization's email.
2. The admin creates a voting session with positions, candidates and a time window. The system generates a unique session code.
3. The admin accredits voters by adding their emails to the session.
4. For each voter the system generates a random password, stores only its bcrypt hash, and emails the plain password once.
5. On the voting page the voter enters the session code, their email and their password.
6. The system checks that the session exists, that now is inside its window, that the voter belongs to this session, and that the credentials match.
7. The voter picks one candidate per position. A vote is saved only if the voter has not already voted for that position.
8. The live results endpoint reflects each vote as it is counted.

Step 1 and where OTP applies are interpretations of the original whiteboard notes. See [open decisions](#open-decisions).

## Data model

Six MongoDB collections. Every document also has `_id`, `createdAt` and `updatedAt` (Mongoose `timestamps: true`).

| Entity        | Fields                                                                                | Relations and constraints                                                  |
| ------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Organization  | `name` (required), `email` (required, unique), `description` (optional)               | Has many VotingSessions through `VotingSession.orgId`.                     |
| VotingSession | `orgId`, `title`, `description`, `code`, `startDate`, `endDate`, `allowAll` (boolean) | `code` is unique across the platform. `endDate` must be after `startDate`. |
| Position      | `title`, `description`, `votingSessionId`                                             | Has many Candidates through `Candidate.positionId`.                        |
| Candidate     | `name`, `positionId`, `avatarUrl`, `tagline`                                          | Belongs to exactly one Position.                                           |
| Voter         | `email`, `votingSessionId`, `orgId`, `password` (bcrypt hash)                         | Unique on (`votingSessionId`, `email`). `password` is never returned.      |
| Vote          | `voterId`, `candidateId`, `positionId`                                                | Unique on (`voterId`, `positionId`): one vote per voter per position.      |

Supporting collection: `LoginCode` holds hashed, expiring admin sign-in codes.

Why the model looks like this (changes from the first sketch):

- The link between an organization and its sessions lives on the session (`orgId`), because one organization has many sessions.
- Positions do not list their candidates. Candidates point at their position.
- `Voter.orgId` lets a voter be scoped to an organization, not only a session.
- `Vote.positionId` lets the database enforce one vote per position with an index instead of a lookup.
- `VotingSession.allowAll` comes from the whiteboard's "Allow: true/false". Its meaning is still open.

## Security rules and integrity constraints

- **Hash every secret.** Passwords and OTPs are stored as bcrypt hashes (cost 10 or higher). The plain value exists only in the email and is never stored or logged. The one exception is the development-only `console` email transport, which prints emails (codes included) to the developer's terminal; config validation refuses it outside `NODE_ENV=development`.
- **Use `crypto` for anything secret.** `Math.random` must not produce passwords, OTPs or session codes.
- **Never return a hash.** Secret fields use `select: false`, and responses return explicit shapes.
- **Enforce the voting window on the server.** Every vote request checks `startDate <= now <= endDate`. Hiding a button is not a control.
- **Enforce one vote per position in the database.** The unique index on (`voterId`, `positionId`) is the real guard. The service check only gives a friendlier error.
- **Isolate tenants.** Every query for sessions, voters and votes is scoped to the signed-in organization. One organization can never read or change another's data.
- **OTPs are short-lived and single-use.** Hashed, expire within minutes, limited attempts.
- **Rate-limit** admin login, OTP, accreditation and voter sign-in.
- **Validate all input at the edge**, including that `endDate` is after `startDate` and that a candidate belongs to the position being voted on.
- **Mitigate credential forwarding.** A voter can pass their password to someone else. Invalidate the credential once the ballot is complete. A one-time sign-in link is a stronger option.
- **Ballot secrecy.** A `Vote` that stores `voterId` next to `candidateId` lets anyone with database access see who voted for whom. Decide secret versus auditable ballots before building voting.

## Phases

We build in phases. Each phase is a feature issue on GitHub, taken through the process in [process.md](process.md): grill, design on the issue, vertical slices, review, end-to-end check. A phase is done when its slices are merged, the audit is clean, and the status table below is updated.

| #   | Phase                    | Delivers                                                                                                                                                                                                                                                                                                                                                     | Settle before starting                                                       |
| --- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| 0   | **Foundations**          | The shared tools later phases build on: safe startup and shutdown, test harness with in-memory MongoDB and a stubbed email service, local MongoDB as a replica set (for transactions), rate limiting, secret-generation helpers, structured logging, ID validation, CORS for the frontend, health check, config validation, lint/format, dependency clean-up | Nothing open                                                                 |
| 1   | **Voting sessions**      | Create, read, update and delete sessions with their positions and candidates in one transactional request; unique session codes; time-window validation; tenant scoping; OpenAPI reference starts here                                                                                                                                                       | Meaning of `allowAll`; secret or auditable ballot (it shapes the Vote model) |
| 2   | **Accreditation**        | Add voters to a session, generate and hash credentials, email them, list and remove voters                                                                                                                                                                                                                                                                   | How voters are added; voter roster scope                                     |
| 3   | **Voting**               | Voter sign-in with session code, email and password; cast a ballot with every check in the flow; one vote per position enforced by index; credential invalidated after voting; integrity tests                                                                                                                                                               | Where OTP applies; ballot rules                                              |
| 4   | **Live results**         | Results aggregation per position and candidate, served by polling or server-sent events, with the agreed visibility rules                                                                                                                                                                                                                                    | Live page visibility                                                         |
| 5   | **Hardening and launch** | Production deployment, CI (GitHub Actions), secrets management, backups, monitoring and alerts, a load test shaped like a real election, a review of the security rules                                                                                                                                                                                      | Hosting provider                                                             |

Phases run in order. A later phase can start early only where it does not depend on an unsettled earlier boundary.

## Status

| Area                      | State                                                                |
| ------------------------- | -------------------------------------------------------------------- |
| Organizations (CRUD)      | Done. Owner-only access to read, update and delete.                  |
| Admin sign-in (email OTP) | Done. Hashed, 10-minute, single-use codes, 5 attempts, rate-limited. |
| Rate limiting             | Admin login limited (Phase 0). Memory store, one process only.       |
| Voting sessions           | Not started.                                                         |
| Accreditation             | Not started.                                                         |
| Voting                    | Not started.                                                         |
| Live results              | Not started.                                                         |
| Automated tests           | Harness in place (Phase 0): HTTP tests on an in-memory replica set.  |

Update this table in the same change that moves an area forward.

## Open decisions

Tick one off when it is settled, and update the matching section above.

- [ ] **Meaning of `allowAll`.** Open voting versus accredited-only, whether voting is currently allowed, or something else. It changes a core security boundary.
- [ ] **Secret or auditable ballot.** A secret ballot needs a record of who has voted that is kept apart from the ballots themselves.
- [ ] **Where OTP applies.** Admin sign-in (built), voter sign-in, or both.
- [ ] **How voters are added.** One at a time, a pasted list, or a CSV import.
- [ ] **Voter roster scope.** A reusable voter list per organization, or fresh accreditation per session.
- [ ] **Live page visibility.** Public or admin-only, and whether running totals show during voting or only after it closes.
- [ ] **Ballot rules.** Single choice per position only, or multiple seats, abstain, or yes/no for unopposed candidates.

Settled:

- [x] **Language:** TypeScript.
- [x] **Email provider:** Brevo (transactional email).
- [x] **Name:** Quorum.
- [x] **Input validation:** `class-validator` DTOs.
- [x] **No repository layer.** Mongoose models are the data-access layer. See [architecture.md](architecture.md#data-access).
- [x] **Organization description** is optional.
- [x] **Frontend** lives in a separate repo. This repo is the API.
