# Maintenance ticket API contract

**Approved API contract.** All 14 operations are implemented and local authentication has been verified against MySQL. The [OpenAPI specification](openapi.yaml) defines payloads and examples. The [requirements](../requirements.md), [data model](../diagrams/erd.mmd) and [sequence](../diagrams/sequence.mmd) govern business behavior.

## Transport and identity

Use JSON under the relative base URL `/api`. The [proposed Railway deployment](../diagrams/architecture.png) serves the Vite build and API from one public HTTPS origin. Express connects to a separate MySQL service over private networking where available. Railway configuration still needs verification.

Use `express-session` with the MySQL-backed `express-mysql-session` store. Reuse the application's `mysql2` pool where the selected versions support it. Keep session persistence separate from the three business entities. Store only Argon2id password hashes. Never log or persist plaintext passwords.

1. Call `GET /auth/csrf` before sign-in. The server creates an anonymous session if necessary and returns `csrfToken` bound to the current session. Use a host-only `sid` cookie with `Path=/`, `HttpOnly`, `SameSite=Lax` and `Secure` over HTTPS. The browser manages the cookie. Keep proof in memory and use `Cache-Control: no-store` on session responses.
2. Send the cookie and `X-CSRF-Token` together on **every POST and PUT**, including login and logout. Both demo roles use `POST /auth/login` with email and password. Check CSRF proof for the current session. Missing or invalid proof returns `403`. With valid proof and a valid authenticated session, a repeat login returns `409` for either the same or a different account. Keep the current identity, session ID and CSRF token. For anonymous login, validate the body and verify the Argon2id hash. On success regenerate the session, invalidate its previous ID and proof, and issue a new cookie. Use the returned user's role. Fetch new proof from `GET /auth/csrf` before the next write.
3. On protected requests, Express checks the session and both deadlines before permissions and write CSRF checks. Derive the user, role, reporter and event actor from trusted server state. Reject undeclared body fields, including client claims about ownership, current status or actor. On reload use `GET /auth/me` to restore the current user and fetch current proof.
4. Call `POST /auth/logout` before signing in again. Invalidate the server session immediately and expire the cookie with matching scope. Clear private queries, drafts, menus, filters, notifications, identity and CSRF proof. Return to sign-in. The old cookie cannot restore access.

### Session deadlines and recovery

Enforce both limits on the server. Start both clocks at successful login. Reject a protected request at or after the earlier of **30 minutes since the last activity** and **8 hours since successful login**. Activity while valid resets only the idle deadline. Never extend the absolute deadline or revive an expired session.

A protected `401` requires the same private state cleanup as logout and a fresh sign-in. If the UI had an authenticated user, display “Your session has expired. Please sign in again.” An anonymous visit needs only the sign-in screen. A login `401` instead shows “Invalid email or password.” For a CSRF `403`, obtain current proof and let the user resubmit. Do not automatically replay writes or treat an authorization denial as expired authentication.

Keep session IDs out of JSON and application JavaScript. Keep authentication tokens out of localStorage. Responses exclude password hashes, secrets, SQL errors and stack traces.

## Operations

Paths below are relative to `/api`. A visible ticket is one the reporter created or any ticket viewed by an operator. List, detail, history, comments and notifications enforce visibility on the server, including direct requests by ID.

| Method and path                        | Access                                                         | Success                                |
| -------------------------------------- | -------------------------------------------------------------- | -------------------------------------- |
| `GET /health`                          | Public                                                         | 200 `{"status":"ok"}`                  |
| `GET /auth/csrf`                       | Public or signed in                                            | 200 session-bound CSRF token           |
| `POST /auth/login`                     | Anonymous session with valid CSRF proof for successful sign-in | 200 user and rotated cookie            |
| `GET /auth/me`                         | Either role                                                    | 200 current user                       |
| `POST /auth/logout`                    | Either role                                                    | 204 empty response                     |
| `GET /operators`                       | Operator                                                       | 200 eligible operators, including self |
| `GET /tickets`                         | Either role                                                    | 200 filtered visible tickets           |
| `POST /tickets`                        | Reporter                                                       | 201 created ticket                     |
| `GET /tickets/{ticketId}`              | Visible ticket                                                 | 200 current ticket                     |
| `PUT /tickets/{ticketId}/assignee`     | Operator                                                       | 200 `changed` and `ticket`             |
| `POST /tickets/{ticketId}/transitions` | Current assigned operator                                      | 200 updated ticket                     |
| `GET /tickets/{ticketId}/history`      | Visible ticket                                                 | 200 chronological events               |
| `POST /tickets/{ticketId}/comments`    | Visible ticket                                                 | 201 comment event                      |
| `GET /notifications`                   | Either role                                                    | 200 recent relevant events             |

## Ticket writes and validation

Use camelCase for JSON and query keys, snake_case for SQL columns and uppercase enum values. For example, `assetCode` maps to `asset_code`, `createdAt` to `created_at` and `comment` to `comment_text`. Expand user references such as `reporter_id`, `assignee_id` and `actor_id` into `reporter`, `assignee` and `actor` objects with `id`, `displayName` and `role`. User and ticket IDs are positive integers. Timestamps use UTC with a trailing `Z` and up to six fractional digits.

Validate submitted text as strings with at least one non-whitespace character. Limits are inclusive and count Unicode code points. Reject missing required fields, nulls, wrong types, extra fields, blank text and out-of-range lengths with `422`. Omit an unused optional comment.

| Action     | Request body fields                                      | Committed effect                                                                                                         |
| ---------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Create     | `title` 3–150, `assetCode` 1–100, `description` 10–2,000 | Generate ID and UTC timestamp. Create an unassigned `PENDING` ticket owned by the session reporter and append `CREATED`. |
| Assign     | `operatorId` of an existing operator                     | Set the assignee and append `ASSIGNED` or `REASSIGNED`. Preserve status.                                                 |
| Start work | `targetStatus: IN_PROGRESS`, optional `comment` 1–1,000  | Require `PENDING`. Append one `STATUS_CHANGED` with any start comment.                                                   |
| Resolve    | `targetStatus: RESOLVED`, required `diagnosis` 5–2,000   | Require `IN_PROGRESS`. Preserve the final assignee and record the diagnosis in the single `STATUS_CHANGED` event.        |
| Comment    | `comment` 1–1,000                                        | Append `COMMENTED` in any status, including `RESOLVED`. Preserve status and assignment.                                  |

**Assignment.** Operators can assign to themselves or another operator. Allow reassignment in Pending and In Progress. Check permissions, ticket existence, open status and target eligibility before duplicate detection. A missing target user or a reporter as target gives `422`. The same eligible assignee returns `200` with `changed: false` and the current ticket, with no write, event or notification. Show “Already assigned to this operator.” A change returns `changed: true` and transfers transition authority immediately.

**Transitions and concurrency.** Reject unsupported targets (including `PENDING`), a diagnosis on start, a comment on resolution, or an invalid diagnosis with `422`. For a valid shape, the MySQL transition procedure locks the ticket and verifies existence, stored status, current assignee and required input. Assignment and transitions serialize on the same ticket. If reassignment commits first, the former assignee gets `403`. If resolution commits first, reassignment gets `409`. Two identical concurrent transitions can commit only once. Reject skips, repeats and reopening. An assignment must precede work.

Each creation, assignment or status change commits with its own event. A failed history insert rolls back the whole operation. After success, refresh the ticket, list and history. On conflict, reload current state before retrying. After an uncertain network outcome, check history before resubmitting a write.

## Filters and ordering

Combine `status`, `createdFrom` and `createdBefore` with AND on visible tickets. Match `created_at >= createdFrom` and `created_at < createdBefore`. Omit either bound for an open interval. Omit all filters to clear. Return all matches by creation time descending, then ticket ID descending. Use unpaginated arrays for the initial demo and `[]` for empty results.

The viewer selects inclusive local calendar days. Validate calendar dates and reject a reversed range before conversion. Convert the first local midnight and the midnight **after** the last day independently to UTC. This handles daylight saving changes without assuming a 24-hour day or the server's time zone. The API validates the UTC instants and rejects equal or reversed instants with `400`.

For a single selected day of March 8, 2026 in New York, the two UTC bounds span 23 hours.

```http
GET /api/tickets?status=PENDING&createdFrom=2026-03-08T05:00:00Z&createdBefore=2026-03-09T04:00:00Z
```

## History and notifications

Return append-only events in ascending `(occurred_at, id)` order. Preserve UTC microseconds and sort IDs numerically in MySQL. Read history `BIGINT` values losslessly through mysql2 and serialize as decimal strings such as `"9007199254740993"`. Avoid conversion through JavaScript `Number`.

Every event includes its ID, ticket ID, session actor, event type and occurrence time. Keep previous and new statuses and assignees distinct. Creation records the new status, assignment records the new operator, and reassignment records both operators. Status events carry both statuses. Unused values are explicitly null. The shortest completed workflow produces four events in order, `CREATED`, `ASSIGNED`, then two `STATUS_CHANGED` events.

The bell returns the latest 20 eligible committed events in reverse history order, or `[]`. Check visibility and recipient before limiting. Reporters receive status changes on their tickets. Operators receive assignments and reassignments naming them as the new assignee at event time. Exclude the actor's own events and deduplicate by event ID. Give actors toast confirmation for successful changes. Failures and duplicate assignments produce no new bell entries. The bell uses existing history with no read tracking, separate notification storage or external delivery.

## Errors

The centralized handler returns a single safe English `error` string. Preserve the foundation responses for malformed JSON, unknown routes and unexpected failures. The example conflict response is `{"error":"Invalid status transition"}`.

| HTTP | Meaning                                                                                                                                                                                                                                                                                      |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400  | Malformed JSON (`Malformed JSON`), invalid path ID, invalid query or date range                                                                                                                                                                                                              |
| 401  | Login returns `Invalid email or password` for invalid credentials. Protected operations return `Authentication required` for an absent, expired or invalidated session.                                                                                                                      |
| 403  | `Invalid CSRF token` for missing or invalid proof. `Access denied` for a disallowed role or a different current assignee. Reject reporter requests for operator-only actions independently of ticket existence.                                                                              |
| 404  | `Ticket not found` for both missing tickets and another reporter's private ticket on detail, history and comment requests. Unknown routes retain `Route not found`.                                                                                                                          |
| 409  | Repeat login with a valid authenticated session and valid CSRF proof. Example response body `{"error":"Sign out before signing in again"}`. Ticket conflicts include an unassigned transition, disallowed status pair, frozen assignment, already resolved ticket or competing state change. |
| 422  | Well-formed JSON that violates body rules, including an ineligible assignment target                                                                                                                                                                                                         |
| 500  | `Internal server error` for unexpected failures, including failed history persistence                                                                                                                                                                                                        |

## Implementation checks

Local integration checks covered the MySQL session store, CSRF, logout and both expiration deadlines. Keep regression coverage for AC-001–AC-005, AC-041 and AC-046–AC-055. Verify the same-origin deployment and private database network during Railway setup.
