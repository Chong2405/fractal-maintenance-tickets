# Maintenance Tickets

Maintenance Tickets is a maintenance incident tracker for the Fractal DTP-L2-2026 challenge. Reporters log problems with equipment or facilities and follow their own tickets. Operators manage assignments and move work through **Pending → In Progress → Resolved**. Each committed action records who performed it and what changed. MySQL transactions keep ticket status and history consistent if a write fails or two operators act at the same time.

**Verified locally at `1bcaefa`.** React, Express and Oracle MySQL support authenticated ticket workflows and all 14 API operations. Railway deployment, a public application URL and external demo access are pending.

[Requirements](docs/requirements.md) · [API contract](docs/api/api-contract.md) · [Sequence](docs/diagrams/sequence.png) · [ERD](docs/diagrams/erd.png) · [Offline mockup](docs/mockups/prototype.pdf) · [Submission checklist](docs/submission-checklist.md)

## Start an already configured machine

Start the existing MySQL instance on localhost port 3307. Keep the generated backend environment and CA file in place. Use Node.js 24.x and two independent PowerShell terminals, each starting at the repository root.

**Terminal 1 — API**

```powershell
Set-Location backend
npm run build
npm run start:local
```

The [local launcher](backend/scripts/start-local.mjs) loads settings via Node's environment file option and starts a child with `NODE_EXTRA_CA_CERTS` available before TLS initialization. Plain `npm start` runs the compiled server directly and expects configuration and CA trust in the process environment.

**Terminal 2 — UI**

```powershell
Set-Location frontend
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Open <http://127.0.0.1:5173>. The browser requests relative `/api` paths. The [Vite proxy](frontend/vite.config.ts) forwards them to port 3000. The [frontend example](frontend/.env.example) documents this proxy. No frontend environment variables are required.

## First installation on Windows

Use Git, Node.js 24.x with npm and PowerShell 7 for masked input. The guarded setup and backend live check target Windows and Oracle MySQL 8.4 on `localhost:3307`. Enable InnoDB and strict SQL mode. Configure a server certificate covering `localhost` and obtain the issuing public CA file independently from your installation. Keep certificate and hostname verification enabled.

```powershell
git clone https://github.com/Chong2405/fractal-maintenance-tickets.git
Set-Location fractal-maintenance-tickets
Set-Location backend
npm ci
npm run build
Set-Location ../frontend
npm ci
npm run build
Set-Location ../backend
```

Continue in `backend/` only for a new installation. Replace the CA placeholder with a readable absolute path. Use the local MySQL root password at the masked prompt.

```powershell
$env:FRACTAL_LOCAL_CA = '<absolute-path-to-public-ca.pem>'
Read-Host 'Local MySQL root password' -MaskInput | node scripts/setup-local.mjs
```

[Setup](backend/scripts/setup-local.mjs) checks the server identity, SQL mode and storage engine. It creates a retained schema with four tables and four procedures, a restricted runtime account, synthetic users and sample incidents. It creates the ignored, untracked `backend/.env` exclusively and restricts access to your Windows user. Do not pre-copy the [backend example](backend/.env.example) or rerun provisioning on a configured database. The example uses `127.0.0.1`. The connected browser check requires exactly the generated `DB_HOST=localhost` and `DB_PORT=3307`. Follow the two-terminal startup above.

## Local sign-in

The application says “Use your local demo account credentials.” Privately open your own generated `backend/.env` in an editor and use the matching value below. Keep the file and values out of Git, screenshots and logs.

| Role     | Email               | Password variable      |
| -------- | ------------------- | ---------------------- |
| Reporter | alex@example.test   | `DEMO_ALEX_PASSWORD`   |
| Reporter | casey@example.test  | `DEMO_CASEY_PASSWORD`  |
| Operator | jordan@example.test | `DEMO_JORDAN_PASSWORD` |
| Operator | morgan@example.test | `DEMO_MORGAN_PASSWORD` |

## Technology choices

| Layer                 | Technology and rationale                                                                                                                                                                                                                                                                                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Frontend              | React provides reusable components for the board, ticket details and forms. Vite builds the app. Tailwind CSS and Lucide React provide styling and icons. TanStack Query manages server data. The app uses React Hook Form and Zod for forms and validation. shadcn/ui is configured.                                                                                          |
| Backend               | Node.js supports a shared TypeScript toolchain and suits the candidate's experience. TypeScript types the application boundaries and database results, with Zod for runtime validation. Express keeps routing and middleware explicit. mysql2 uses a connection pool and direct SQL. The backend verifies Argon2id hashes and uses express-session with express-mysql-session. |
| Database              | Oracle MySQL 8.4 with InnoDB provides foreign keys, stored procedures, transactions and row locks for state changes and history.                                                                                                                                                                                                                                               |
| Quality and contracts | Vitest, Supertest, ESLint and Prettier support automated tests and code checks. OpenAPI 3.1 describes the API, and Mermaid provides editable diagrams.                                                                                                                                                                                                                         |
| Hosting target        | Railway can host the app and a separate MySQL service with a public HTTPS entry point and private database networking. Deployment is pending.                                                                                                                                                                                                                                  |

The challenge lists .NET and Python as backend options. The candidate selected Node.js based on prior experience and reports that the organizers indicated flexibility. Written approval is unverified.

## Workflow and permissions

| Action                  | Rule                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Create and view tickets | Reporters provide a title, equipment or asset identifier, and description. A new ticket starts in Pending without an assignee. Reporters see only their own tickets. Operators see all tickets.                                                                                                                                                                               |
| Assign or reassign      | An operator can assign a Pending or In Progress ticket to themselves or another operator. Assignment preserves status and transfers transition authority to the new assignee. Assigning the current operator again returns a no-change result without a write, history entry or notification. Resolved tickets keep their final assignee.                                     |
| Start work              | The current assignee can move a Pending ticket to In Progress and optionally add a comment to that event.                                                                                                                                                                                                                                                                     |
| Resolve                 | The current assignee can move an In Progress ticket to Resolved with a nonblank diagnosis of 5–2,000 characters. Skips, reversals, repeats and reopening are rejected without changes to status or history.                                                                                                                                                                   |
| Comment                 | A reporter on their own ticket or any operator can comment in any status, including Resolved. Comments leave status unchanged. The application exposes history as append-only.                                                                                                                                                                                                |
| Filter and notify       | Filters combine status and creation dates in the viewer's local calendar while retaining ticket visibility. The bell shows up to 20 recent eligible committed events. Reporters receive status changes on their tickets, and operators receive assignments and reassignments to them. Actors get feedback for their own writes, so those events are excluded from their bell. |

## Architecture

The local stack presents a same-origin React application and Express JSON API under `/api`. Routes apply request validation, session and permission checks. Controllers translate HTTP input and output. Services enforce use-case rules. Repositories scope reads to the authenticated actor, call procedures through mysql2 and map database results. The database rechecks write rules that depend on current ticket state within the transaction.

| Diagram                          | Rendered                               | Editable                                   |
| -------------------------------- | -------------------------------------- | ------------------------------------------ |
| Architecture                     | [PNG](docs/diagrams/architecture.png)  | [Mermaid](docs/diagrams/architecture.mmd)  |
| Entity relationships             | [PNG](docs/diagrams/erd.png)           | [Mermaid](docs/diagrams/erd.mmd)           |
| State machine                    | [PNG](docs/diagrams/state-machine.png) | [Mermaid](docs/diagrams/state-machine.mmd) |
| Creation and transition sequence | [PNG](docs/diagrams/sequence.png)      | [Mermaid](docs/diagrams/sequence.mmd)      |

## Repository layout

| Path                   | Contents                                                   |
| ---------------------- | ---------------------------------------------------------- |
| [frontend/](frontend/) | React and Vite application                                 |
| [backend/](backend/)   | Express service, MySQL adapter, repositories and tests     |
| [database/](database/) | Schema, stored procedures and isolated database validation |
| [docs/](docs/)         | Requirements, API contract, diagrams and offline prototype |

## Database design

`users` stores reporter and operator identities, unique emails and password hashes. `tickets` records the reporter, optional current assignee and status. One ticket has many `ticket_history` entries. Foreign keys prevent orphan records and keep the reporter, assignee, event actor and historical assignees distinct. History is ordered by UTC timestamp and numeric event ID. The API contract exposes history IDs as decimal strings to preserve MySQL `BIGINT` precision.

The [sessions table](database/schema/004_sessions.sql) stores session IDs, expiry and serialized data. Setup grants the runtime account session writes while business changes go through procedures.

## Authentication and demo access

The authentication service uses email and password with Argon2id hash verification. Both demo roles use the standard `POST /api/auth/login` endpoint with valid account credentials. Express uses `express-session` with `express-mysql-session`, sharing the application MySQL pool. The browser manages an HttpOnly `sid` cookie with SameSite=Lax, Path=/ and Secure over HTTPS. POST and PUT requests include session-bound `X-CSRF-Token` proof, renewed after successful login regenerates the session.

The server enforces a 30-minute idle timeout and an 8-hour absolute limit. Activity resets only the idle timeout. Logout invalidates the session on the server. An authenticated repeat login with valid CSRF proof returns HTTP 409 and asks the user to sign out first, even for the same account. The current identity, session ID and proof are preserved. Missing or invalid CSRF proof returns HTTP 403.

For the **offline prototype**, open [index.html](docs/mockups/index.html) locally with its sibling CSS and JavaScript files. Expand **Offline prototype emails** to find the fictional identities and enter any non-empty made-up value in the password field. The simulation keeps ticket changes in memory across sign-outs and resets them on reload. Its demo identities are separate from real application accounts.

![Reporter dashboard design preview from the offline prototype](docs/mockups/assets/reporter.png)

[Standalone PDF mockup](docs/mockups/prototype.pdf) · [Interface design specification](docs/mockups/design-spec.md)

## API reference

The [OpenAPI specification](docs/api/openapi.yaml) describes the payloads. The [Express app](backend/src/app.ts) implements health, authentication, operator lookup, ticket creation, listing and details, assignment, transitions, history, comments and notifications. Listing combines status with an inclusive UTC start and exclusive UTC end.

## Testing and validation

Run these fast checks separately in `backend/` and `frontend/`.

```powershell
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
```

At `1bcaefa` both packages passed all five checks with 116 isolated backend tests and 13 frontend tests. Local verification used MySQL 8.4.13 over TLS 1.3 with restricted access. Certificate checks accepted localhost and 127.0.0.1 and rejected a mismatched hostname. Connected checks covered session persistence across backend restart, expiry, CSRF, logout, rollback and competing writes.

### Optional integration checks

In `backend/`, set `FRACTAL_LOCAL_CA` as above. The [live backend check](backend/scripts/test-live.mjs) writes to a temporary schema with a temporary account and attempts cleanup of both. Check its cleanup report.

```powershell
Read-Host 'Local MySQL root password' -MaskInput | node scripts/test-live.mjs
```

For browser checks use installed Microsoft Edge from `frontend/`. Stop local servers first.

- `node tests/browser.mjs` exercises the UI with mocked API responses.
- `node tests/preview.mjs` checks the compiled frontend against a stub backend.
- `node tests/live.mjs` starts its own processes and writes synthetic incidents to the retained database. It needs both builds, the configured local environment and free ports 3000, 5173 and 4173. To resume an interrupted run, append its printed eight-character lowercase hexadecimal label as the first argument to the same command.

Edge verification covered full workflows at 1440 and 390 px, layout and filtering at 1280, 768 and 360 px and compiled preview at 1280 px.

## Deployment and limitations

The intended Railway setup uses an Express service to serve the built React assets and API on one public HTTPS origin, plus a separate MySQL service over private networking. Static assets, same-origin API access, database TLS and session behavior must be verified on the deployed environment before publishing a live URL.

The contract uses unpaginated ticket lists for the demo and limits the notification bell to 20 eligible events. The bell reads committed history on demand, with no external delivery or read tracking.
