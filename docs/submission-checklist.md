# Maintenance Tickets release checklist

Use this checklist to verify the release candidate for DTP-L2-2026. The design artifacts are available locally. Public links, deployment, integrated testing and submission are pending. Check each item against the version submitted for evaluation.

## Mandatory acceptance conditions

Section 8 of the challenge lists these conditions for admission to grading.

- [ ] Submit every deliverable before the final deadline on Day 4.
- [ ] Confirm that the repository is public and accessible.
- [ ] Confirm that the deployed application is accessible at a public URL.
- [ ] Run the project locally by following the README.
- [ ] Verify that code, commits, variable names and the README are in English.
- [ ] Include frontend, backend and stored procedure source in the repository.
- [ ] Submit the prototype of the system screens.
- [ ] Include all prompts used for AI assistance in `PROMPTS.md`, as required when AI was used.
- [ ] Move a ticket through valid states, verify recorded history and confirm rejection of invalid transitions.

## Google Form resources

Supply five public URLs in the order below. The local links identify the files to publish. Verify every public target in a signed-out browser.

| #   | Resource and local evidence                                                                                                                    | Intended public target and final check                                                                                                 | Status                             |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| 1   | Public repository URL · [Frontend](../frontend/), [backend](../backend/), [schema](../database/schema/), [procedures](../database/procedures/) | GitHub or GitLab repository. Inspect source and clear, progressive English commits without signing in.                                 | Publication pending                |
| 2   | Deployed application URL · [Access instructions](../README.md)                                                                                 | HTTPS app. Reach sign-in, use both demo accounts and verify the full workflow and saved data.                                          | Deployment and demo access pending |
| 3   | Sequence diagram URL · [PNG](diagrams/sequence.png) · [Mermaid](diagrams/sequence.mmd)                                                         | Direct readable image. Trace the reporter and operator through frontend, API and database for creation, transition and history writes. | Local export only                  |
| 4   | Entity-relationship diagram URL · [PNG](diagrams/erd.png) · [Mermaid](diagrams/erd.mmd)                                                        | Direct readable image. Inspect entities, fields, primary and foreign keys, and one ticket to many events and comments.                 | Local export only                  |
| 5   | Interface mockup URL · [PDF](mockups/prototype.pdf) · [Interactive prototype](mockups/index.html)                                              | Direct 13-page PDF. Open creation, board, details, operator actions, history and responsive layouts.                                   | Local export only                  |

- [ ] Answer **Yes** to the AI-use question.
- [ ] Review the next form page for additional fields. Its contents are pending verification.

## Supporting documentation

- [ ] Compare the [README](../README.md) and [requirements](requirements.md) with the release build and its permissions.
- [ ] Check the [API contract](api/api-contract.md) and [OpenAPI specification](api/openapi.yaml) against the registered routes, payloads, errors and security behavior.
- [ ] Compare the [architecture](diagrams/architecture.png) and [state machine](diagrams/state-machine.png) with deployed services and allowed transitions.
- [ ] Verify the [ERD](diagrams/erd.png) against installed tables and the [sequence](diagrams/sequence.png) against transaction boundaries.
- [ ] Compare the [interactive prototype](mockups/index.html), [mockup PDF](mockups/prototype.pdf) and [design specification](mockups/design-spec.md) with the desktop and mobile application.

## Manual workflow

Use two reporters and two operators. Record the ticket ID and compare the history after each action. **Core** covers the challenge workflow. **Project** covers the chosen roles, authentication and diagnosis rules. **Bonus** identifies the three additional features. Assignment is required to start work in this implementation.

1. [ ] **Project** — Sign in as a reporter, reload and verify the same identity. Try invalid credentials separately (AC-001, AC-003, AC-046).
2. [ ] **Core** — Submit a title, asset code and description. Find the new unassigned `PENDING` ticket and its single `CREATED` event with the correct actor (AC-006).
3. [ ] **Project** — Sign out. Confirm the old session fails and private views clear. A second reporter must receive no access through lists, direct IDs, comments or history (AC-004, AC-008, AC-051).
4. [ ] **Project** — Sign in as an operator. Find both reporters' tickets. Attempt to start unassigned work and confirm rejection (AC-002, AC-009, AC-034).
5. [ ] **Bonus** — Self-assign, repeat the assignment and check that only one event exists. Assign another ticket to a colleague and check its recipient (AC-018, AC-035, AC-038, AC-043).
6. [ ] **Core** — Attempt a direct jump to Resolved with a diagnosis. Verify a controlled rejection and unchanged history. Select **Start Work** as the assignee and confirm `IN_PROGRESS` with one status event (AC-010, AC-013).
7. [ ] **Bonus** — Reassign while in progress. Check both assignees in history, unchanged status and immediate loss of transition authority for the former assignee (AC-036).
8. [ ] **Project and core** — As the new assignee, try a blank or short diagnosis, then resolve with a valid diagnosis. Verify `RESOLVED`, the final operator and diagnosis in the status event. Reject reopening and reassignment (AC-011, AC-012, AC-014, AC-037).
9. [ ] **Core** — Add a comment after resolution. Reload as the original reporter and verify chronological, append-only history, actor attribution and retained status (AC-017, AC-027, AC-028).
10. [ ] **Bonus** — Combine status and inclusive local creation dates, then clear filters. Verify reporter start and resolution notifications, operator assignment notifications and suppression of self-notifications (AC-024–AC-026, AC-035, AC-043).
11. [ ] **Project** — Check CSRF renewal and both session deadlines. Repeat login for the same and another account. Valid proof returns 409 and preserves identity, session ID and token. Invalid proof returns 403 (AC-047–AC-055).

## Database integrity

Isolated MySQL validation previously covered constraints, procedures, rollback, concurrent writes and repository access. Authentication tests used isolated sessions and mocked SQL. Verify the following through the integrated application using a disposable test database for fault and race cases.

- [ ] Confirm foreign keys reject orphan history and preserve user, ticket and assignee references (AC-031).
- [ ] Verify atomic creation and exercise all four [procedures](../database/procedures/). Compare stored ticket state with its latest status event after each commit.
- [ ] Force history insertion failure and verify rollback. Compare rows before and after invalid transitions and unauthorized assignments (AC-022, AC-029).
- [ ] Race two starts and then race reassignment against transition. Verify one valid outcome per committed order and current-assignee checks under lock (AC-023, AC-040).
- [ ] Reconnect and verify persistent events and comments. A minimal completed ticket has four ordered events (AC-027).
- [ ] Verify [session table](../database/schema/004_sessions.sql) installation, restricted access, trusted TLS, session persistence across requests and server-side invalidation on logout or expiration.

## Public repository readiness

- [ ] Review English code, comments, commits, README and API documentation. Check meaningful progression and separation of business rules from controllers.
- [ ] Confirm both source trees, npm lockfiles, SQL files and public artifacts are included. Check environment examples for placeholders and exclude secrets, private configuration, attachments and local-only dependencies.
- [ ] Open every relative link and image from a clean checkout. Reproduce dependency installation, database setup and startup using the README.
- [ ] In each package run `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` and `npm run build`. Review the isolated database validation results.

## Deployment readiness

- [ ] Open the public HTTPS URL signed out. Check the frontend, refreshed routes, mobile controls and backend health.
- [ ] Inspect the `sid` cookie for HttpOnly, Secure, SameSite=Lax and Path=/. Verify authentication, CSRF and sign-out with the deployed origin.
- [ ] Verify database connectivity, stored procedure execution and durable history through the full reporter and operator workflow. Refresh the browser and confirm saved state.

## Evaluation coverage

The base rubric totals **100 points** with a passing threshold of **70**. States below describe evidence available for review. The evaluator assigns the score.

| ID    | Criterion                                   |  Points | Evidence                                                                             | Verification state                        |
| ----- | ------------------------------------------- | ------: | ------------------------------------------------------------------------------------ | ----------------------------------------- |
| R2.1  | Creation form and status panel or list      |      10 | Mockup and working board                                                             | Prototype reviewed, React pending         |
| R2.2  | Valid backend state transitions             |      16 | Transition procedure and API workflow                                                | Isolated SQL checked, integration pending |
| R2.3  | Invalid transition blocking                 |      10 | Rejected skip, reversal and repeat with unchanged history                            | Isolated SQL checked, API pending         |
| R2.4  | Ticket-to-history referential integrity     |      10 | Foreign keys and orphan rejection                                                    | Isolated schema checked                   |
| R2.5  | Stored procedure for transition and history |       8 | [Transition SQL](../database/procedures/003_transition_ticket.sql) and rollback case | Isolated procedure checked                |
| R2.6  | Persistent events and comments              |       8 | History rows and reload                                                              | Database checked, browser pending         |
| R2.7  | Separation of responsibilities              |       8 | Architecture, controllers, services and repositories                                 | Partial implementation                    |
| R2.8  | Creation and transition sequence            |       8 | Sequence diagram                                                                     | Local export reviewed                     |
| R2.9  | Ticket and history ERD                      |       6 | ERD and schema                                                                       | Local export reviewed                     |
| R2.10 | Deployed public application                 |       8 | Signed-out URL and workflow                                                          | Pending                                   |
| R2.11 | Public frontend, backend and procedures     |       4 | Repository and commit history                                                        | Publication pending                       |
| R2.12 | Clear README and English code               |       4 | Clean-checkout run and language review                                               | Draft available, final review pending     |
|       | **Total**                                   | **100** |                                                                                      |                                           |

**Bonus, up to 10 points combined.** Verify operator assignment, status and date filters, and simulated status-change notifications. Authentication and session policy are project decisions outside the bonus allocation.

## Final submission

- [ ] Confirm the deadline time zone for December 28, 2026 at 9:30 a.m. Verify the submission time against the confirmed deadline.
- [ ] Reopen the repository and application signed out. Check both direct diagram links at readable zoom and open the PDF through its public link.
- [ ] Supply all five URLs in order. Verify the AI disclosure, review all subsequent fields and check the complete deliverable set before submitting.
- [ ] Retain the submission confirmation and keep the application and resources accessible for evaluation.
- [ ] For the committee presentation, be ready to explain the architecture, sequence, source code, engineering practices, stack choices and hardest technical problem partly or entirely in English.
