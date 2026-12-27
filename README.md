# Maintenance Tickets

Maintenance Tickets is a maintenance incident tracker for the Fractal DTP-L2-2026 challenge. Reporters log problems with equipment or facilities and follow their own tickets. Operators manage assignments and move work through **Pending → In Progress → Resolved**. Each committed action records who performed it and what changed. MySQL transactions keep ticket status and history consistent if a write fails or two operators act at the same time.

## Live application

**Public URL:** Pending verified deployment.  
**Application demo access:** Pending confirmation of the preconfigured reporter and operator accounts.

## Implementation status

| Capability                                                                        | Available in this checkout                                                                                                                                                                                                                                                        |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP service                                                                      | Express startup, health, authentication, ticket creation, ticket listing and ticket detail routes, with JSON error handling.                                                                                                                                                      |
| Ticket creation, assignment, reassignment, transitions, diagnosis and comments    | Ticket creation is implemented with reporter authorization and CSRF. Operator listing and assignment handlers and the assignment procedure are present. Their final integration verification is pending. Transition and comment endpoints remain pending.                         |
| Ticket board, details, chronological history, filters and simulated notifications | Authenticated ticket listing and detail endpoints. Reporter ownership restrictions and operator visibility are enforced. Status and date filters use half-open UTC bounds. The offline prototype demonstrates other interactions. React remains a starter foundation.             |
| Email/password authentication and role-based access                               | The server entry point mounts authentication and ticket handlers. Automated authentication and session middleware tests pass. Live MySQL-backed verification is pending. Role and ownership checks exist in the ticket data layer. The offline prototype demonstrates both roles. |
| Responsive interface                                                              | Desktop and mobile design in the offline prototype. The React application currently has a starter shell.                                                                                                                                                                          |

## Technology choices

| Layer                 | Technology and rationale                                                                                                                                                                                                                                                                                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Frontend              | React provides reusable components for the board, ticket details and forms. The shell uses Vite, Tailwind CSS, Lucide React and TanStack Query. shadcn/ui is configured. React Hook Form and Zod are declared for form integration.                                                                                                                                            |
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

The target is a same-origin React application and Express JSON API under `/api`. Routes apply request validation, session and permission checks. Controllers translate HTTP input and output. Services enforce use-case rules. Repositories scope reads to the authenticated actor, call procedures through mysql2 and map database results. The database rechecks write rules that depend on current ticket state within the transaction.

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

## Database design and installation

`users` stores reporter and operator identities, unique emails and password hashes. `tickets` records the reporter, optional current assignee and status. One ticket has many `ticket_history` entries. Foreign keys prevent orphan records and keep the reporter, assignee, event actor and historical assignees distinct. History is ordered by UTC timestamp and numeric event ID. The API contract exposes history IDs as decimal strings to preserve MySQL `BIGINT` precision.

Use Oracle MySQL 8.4 with InnoDB and strict SQL mode. Select an empty database in the `mysql` client using a schema setup account. From the repository root, run these files in the order shown. `DELIMITER` in the procedure files is handled by the client.

```sql
SET SESSION sql_mode = 'STRICT_ALL_TABLES,ONLY_FULL_GROUP_BY,NO_ENGINE_SUBSTITUTION';
SOURCE database/schema/001_users.sql
SOURCE database/schema/002_tickets.sql
SOURCE database/schema/003_ticket_history.sql
SOURCE database/procedures/001_create_ticket.sql
SOURCE database/procedures/002_assign_ticket.sql
SOURCE database/procedures/003_transition_ticket.sql
SOURCE database/procedures/004_add_ticket_comment.sql
```

| Procedure               | Responsibility                                                                                                                                                              |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sp_create_ticket`      | Create an unassigned Pending ticket and append `CREATED` in one transaction.                                                                                                |
| `sp_assign_ticket`      | Lock the ticket, check eligibility, and apply an assignee change with `ASSIGNED` or `REASSIGNED`. Report duplicate assignments as unchanged.                                |
| `sp_transition_ticket`  | Lock the ticket and check the latest status and assignee. Commit status and `STATUS_CHANGED` together, including the start comment or resolution diagnosis when applicable. |
| `sp_add_ticket_comment` | Check visibility and append one `COMMENTED` event without changing ticket state.                                                                                            |

The procedures own their transaction boundaries. Assignment and transition lock the same ticket row so competing writes recheck committed state before proceeding. A failed history insert rolls back the associated mutation.

For authentication, also install [database/schema/004_sessions.sql](database/schema/004_sessions.sql) in the same schema before starting the session-enabled API. This independent table holds session IDs, expiry and serialized session data. The store is configured to use the existing table. Use a separate setup account for DDL and a restricted runtime account for business reads, procedure execution and the session store's reads and writes. Session integration and demo account provisioning still need verification. SQL under `database/tests/` is for isolated validation.

## Run locally

Use **Node.js 24.x** and npm with the checked-in lockfiles. This checkout was inspected with Node.js 24.10.0 and npm 11.12.0. Install backend and frontend dependencies separately with `npm ci`.

Copy [backend/.env.example](backend/.env.example) to `backend/.env` for local development. `NODE_ENV` and `PORT` configure the server. Set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` and `DB_PASSWORD` for the restricted account. Set `SESSION_SECRET` to a private random value with at least 32 bytes of entropy. `TRUST_PROXY` is optional and takes comma-separated trusted ingress addresses or CIDRs. The reference local setup uses Oracle MySQL 8.4.13 on port 3307 because MariaDB occupies 3306. Configure the port for your MySQL instance. The current backend rejects loopback connections on port 3306.

The pool verifies the TLS certificate and host identity. Use a `DB_HOST` covered by the server certificate, and set `NODE_EXTRA_CA_CERTS` before starting Node.js if a private issuer needs to be trusted. Keep database credentials and certificate material outside version control. [frontend/.env.example](frontend/.env.example) lists the public `VITE_API_BASE_URL` setting for API integration. Vite exposes `VITE_` values in the browser bundle.

| Working directory | Development                                                                                     | Production build and entry point                                                                                                                           |
| ----------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend/`        | `npm run dev` loads `.env` and starts the API on port 3000 by default. Check `GET /api/health`. | `npm run build` compiles to `dist/`. `npm start` runs the compiled server. Supply environment values through the process environment for this entry point. |
| `frontend/`       | `npm run dev` starts Vite. Open the local URL printed by Vite.                                  | `npm run build` type-checks and emits the static bundle into `dist/`.                                                                                      |

The commands match the package manifests. The schema order matches the database validation runners. Installation of the session table, restricted account setup and trusted TLS configuration are pending. A clean-checkout run must still verify live MySQL authentication and the connected workflow.

## Authentication and demo access

The authentication service uses email and password with Argon2id hash verification. Both demo roles will use the standard `POST /api/auth/login` endpoint with valid account credentials. Express uses `express-session` with `express-mysql-session`, sharing the application MySQL pool. The browser manages an HttpOnly `sid` cookie with SameSite=Lax, Path=/ and Secure over HTTPS. POST and PUT requests include session-bound `X-CSRF-Token` proof, renewed after successful login regenerates the session.

The server enforces a 30-minute idle timeout and an 8-hour absolute limit. Activity resets only the idle timeout. Logout invalidates the session on the server. An authenticated repeat login with valid CSRF proof returns HTTP 409 and asks the user to sign out first, even for the same account. The current identity, session ID and proof are preserved. Missing or invalid CSRF proof returns HTTP 403.

For the **offline prototype**, open [index.html](docs/mockups/index.html) locally with its sibling CSS and JavaScript files. Expand **Offline prototype emails** to find the fictional identities and enter any non-empty made-up value in the password field. The simulation keeps ticket changes in memory across sign-outs and resets them on reload. Its demo identities are separate from real application accounts.

![Reporter dashboard design preview from the offline prototype](docs/mockups/assets/reporter.png)

[Standalone PDF mockup](docs/mockups/prototype.pdf) · [Interface design specification](docs/mockups/design-spec.md)

## API reference

The [OpenAPI specification](docs/api/openapi.yaml) and [API contract](docs/api/api-contract.md) describe the approved operations for health, authentication, operators, tickets, assignments, transitions, history, comments and notifications. The server entry point registers health, authentication, ticket creation, ticket listing and ticket detail. Ticket creation requires an authenticated reporter and CSRF proof. Listing and details enforce reporter ownership and operator visibility. Status and creation date filters combine using inclusive UTC lower bounds and exclusive UTC upper bounds. Ticket writes map typed database errors to controlled HTTP responses. Operator listing and assignment handlers are also present, with final integration verification pending. Transition, history, comment and notification endpoints remain pending. Live MySQL session and end-to-end workflow verification remain pending.

## Testing and validation

From each package directory, run `npm run typecheck` to check TypeScript, `npm run lint` for code rules, `npm run format:check` for formatting, `npm test` for the Vitest suite and `npm run build` for the production build. Automated tests cover the React shell, Express routing, configuration, repositories, authentication and session middleware. Isolated sessions and mocked SQL exercise CSRF checks, session regeneration, both expiration limits, repeat login and logout. Live MySQL session verification is pending.

The database runners check schema constraints, rollback on history failure, assignment and transition races, and typed reads and procedure calls. With backend dependencies installed, the following are the existing local-only commands from the repository root in PowerShell 7.

```powershell
Read-Host 'Local MySQL root password' -MaskInput | node database/tests/validate.mjs
Read-Host 'Local MySQL root password' -MaskInput | node database/tests/validate-procedures.mjs
Read-Host 'Local MySQL root password' -MaskInput | node backend/tests/mysql.integration.ts
```

These runners expect the reference MySQL Community Server 8.4.13 on loopback port 3307 and a local administrative account. Each creates and retains a separate synthetic schema. Their test-only TLS configuration accepts the local certificate without verifying it. The application pool requires certificate and host verification. End-to-end validation still needs to cover sign-in, access boundaries, assignment and resolution, persisted history after reload and production session behavior.

## Deployment and limitations

The intended Railway setup uses an Express service to serve the built React assets and API on one public HTTPS origin, plus a separate MySQL service over private networking. Static assets, same-origin API access, database TLS and session behavior must be verified on the deployed environment before publishing a live URL.

The contract uses unpaginated ticket lists for the demo and limits the notification bell to 20 eligible events. The bell reads committed history on demand, with no external delivery or read tracking.
