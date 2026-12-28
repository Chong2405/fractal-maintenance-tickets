# Maintenance Ticket Management System Requirements

## 1. Introduction

The Fractal L2 maintenance ticket challenge (DTP-L2-2026) asks teams to track incidents from creation through resolution and preserve a reliable history of each action. This document defines the roles, permissions, lifecycle and acceptance scenarios for the system. Section 14 maps the requirements to the challenge rubric. Section 16 records the project decisions that guide implementation.

| Classification | Meaning |
| --- | --- |
| Challenge | Mandatory in the original brief. |
| Approved | A project decision approved for the initial release. |
| Bonus | An optional challenge feature included in the approved project scope. |

## 2. Project Objectives

- Let reporters register maintenance incidents for equipment or physical infrastructure and follow their own tickets.
- Let operators manage maintenance work through a controlled lifecycle, from Pending through In Progress to Resolved.
- Keep ticket state and persistent history consistent, including after failed or concurrent operations.

## 3. Scope

**Challenge.** Core scope includes ticket creation, a status board or list, backend enforcement of the state machine, relational ticket history, and a stored procedure that changes status and records history. The delivery package includes a public end-to-end app, public source with progressive commits, a standalone UI mockup, sequence diagram, ERD, English README, and AI prompt disclosure when applicable. Submit all artifacts before the final deadline. The sequence diagram covers creation and transition with history writes. The ERD shows entities, fields, and relationships. The architecture diagram supports the technical defense.

**Approved.** Open the shared demo directly as Alex. The selector changes the current actor without authenticating a visitor.

**Bonus.** Operator assignment, status and date filters, and simulated status-change notifications are approved for the initial release.

## 4. User Roles

- **REPORTER.** Registers incidents and follows tickets they created. Ownership comes from the selected identity at creation.
- **OPERATOR.** Views and comments on all tickets and manages assignment in Pending and In Progress. Only the current assignee can start work or resolve a ticket with a diagnosis.

Every visitor may choose either role through one of four fictional identities. Visibility restrictions apply within the selected view.

## 5. Permissions Matrix

The frontend reflects the permissions below. The backend enforces role, ticket ownership, and operation-specific rules for every protected request.

| Action | Scope | Reporter | Operator |
| --- | --- | --- | --- |
| Choose a demo identity | Approved | Yes | Yes |
| Create a ticket | Approved | Yes | No |
| View ticket board or list, details, and history | Approved | Own tickets | All tickets |
| Add comments in any status | Approved | Own tickets | All tickets |
| View the current assignee | Bonus | Own tickets | All tickets |
| Assign or reassign to an operator | Bonus | No | Pending or In Progress, to self or another operator |
| Start work | Approved | No | Current assignee, from Pending only |
| Register a diagnosis and resolve | Approved | No | Current assignee, from In Progress only |
| Filter tickets | Bonus | Own tickets | All tickets |
| Receive relevant simulated notifications | Bonus | Own ticket starts or resolves | Assignment or reassignment to them |
| Edit or delete historical events | Approved | No | No |
| Delete a ticket | Approved | No | No |

## 6. Functional Requirements

| ID | Class | Requirement |
| --- | --- | --- |
| FR-001 | Approved | Open the board directly using GET /api/demo/session and change personas with PUT /api/demo/identity. |
| FR-002 | Approved | Protect application routes and backend operations. Enforce role, ownership, and operation-specific permissions on reads and writes, including direct requests by ticket ID. |
| FR-003 | Approved | Offer Alex and Casey as reporters and Jordan and Morgan as operators. |
| FR-004 | Challenge | Provide a ticket creation form with title, equipment or asset identifier, and description. |
| FR-005 | Approved | Accept creation only from a reporter. Generate the unique ticket identifier and UTC creation timestamp. Set the selected reporter as owner, leave the ticket unassigned, and commit it in Pending with its creation event. Apply BR-002. |
| FR-006 | Challenge | Provide a board or list that shows tickets and their current status. |
| FR-007 | Approved | Provide details and chronological history for accessible tickets, including the title, asset, description, current status, and relevant recorded events. |
| FR-008 | Challenge | Enforce valid transitions in the backend and reject invalid transitions. Apply the complete matrix in Section 7. |
| FR-009 | Approved | Let the current assignee enter a valid diagnosis when resolving a ticket and preserve it in the successful resolution event. Follow BR-003. |
| FR-010 | Challenge | Persist ticket events and comments. Provide comment entry to authorized users under BR-005. |
| FR-011 | Bonus | Let operators assign and reassign Pending and In Progress tickets to themselves or other existing operators. Display the current assignee and retain assignment history. Apply BR-006 and BR-014. |
| FR-012 | Bonus | Let users filter by status and either or both creation date bounds, combine filters, and clear them. Apply local calendar dates and visibility rules from Section 12. |
| FR-013 | Bonus | Show relevant recent, committed status and assignment events in an in-app notification bell. Use ticket history and the recipient rules in Section 12. |
| FR-014 | Approved | Give the actor a confirmation toast after a successful operation and controlled feedback for unsuccessful operations. Show a no-change message for duplicate assignment. Refresh relevant ticket and history views after a committed write. |

## 7. Ticket Lifecycle

**Approved.** A reporter creates an unassigned Pending ticket. Assignment is a separate action that preserves status. The backend rejects transition requests on unassigned tickets and requests from anyone other than the selected current assignee. The only status transitions are shown below.

| Current status | Requested status | Outcome | Required conditions or reason | History effect |
| --- | --- | --- | --- | --- |
| Pending | Pending | Rejected | Same-status request | No event |
| Pending | In Progress | Allowed | Assigned ticket, selected current assignee, and a valid start-work comment if supplied | Append one status event with the previous and new status and any start-work comment |
| Pending | Resolved | Rejected | In Progress is required first, even with a diagnosis | No event |
| In Progress | Pending | Rejected | Reverse transition | No event |
| In Progress | In Progress | Rejected | Same-status request | No event |
| In Progress | Resolved | Allowed | Selected current assignee and a valid diagnosis of 5 to 2,000 characters | Append one status event with the previous and new status and the diagnosis |
| Resolved | Pending | Rejected | Resolved is terminal | No event |
| Resolved | In Progress | Rejected | Resolved is terminal | No event |
| Resolved | Resolved | Rejected | Same-status request | No event |

## 8. Business Rules

| ID | Class | Rule |
| --- | --- | --- |
| BR-001 | Approved | A reporter's access is limited to their own tickets, including details, history, and comments. Operators can view all tickets. Roles, ownership, and event authorship come from trusted application state and the selected identity. A valid session identifies one user. Reject expired or invalidated sessions on protected requests with HTTP 401 before processing a write. |
| BR-002 | Approved | Require valid title, equipment or asset identifier, and description on creation. Apply BR-013 and Section 10. The system determines the initial values listed in FR-005. |
| BR-003 | Approved | Require a valid diagnosis on resolution under BR-013. Preserve it in the committed resolution event. A diagnosis cannot bypass the lifecycle. |
| BR-004 | Approved | Apply the exhaustive Section 7 matrix. Reject unknown status values, unauthorized requests, and changes the committed status does not allow. Only the current assigned operator can start or resolve a ticket. Resolved is terminal. |
| BR-005 | Approved | Authorized users can add a valid standalone comment in any status. Append one comment event and preserve status. If a start-work comment is supplied, apply the same limits and record it in the status event. |
| BR-006 | Bonus | Operators can assign or reassign Pending and In Progress tickets to themselves or another existing operator. Preserve status and append the applicable history event atomically. On reassignment, transition authority transfers to the new assignee. Freeze the assignee at resolution. |
| BR-007 | Approved | History is append-only through the application. Users cannot edit or delete a history event or delete a ticket. |
| BR-008 | Approved | Store timestamps in UTC and display history chronologically. The actor is the selected user who performed the action. |
| BR-009 | Challenge | Keep every history event linked to its ticket. Use a stored procedure for the status update and its associated history write. |
| BR-010 | Approved | Creation, status changes, assignments, and reassignments each commit together with their required history event. A failed or denied operation contributes no ticket or history changes. |
| BR-011 | Approved | Check the latest committed status and assignee atomically with the status write and history insert. Serialize competing assignment and transition writes on the same ticket. A previous assignee cannot complete a transition after reassignment commits. At most one of two simultaneous identical valid transitions can succeed. |
| BR-012 | Bonus | Filters and notifications preserve ticket visibility. Only committed status, assignment, and reassignment events can generate the corresponding notifications. |
| BR-013 | Approved | Reject missing required values, invalid types, empty or whitespace-only supplied text, and lengths outside Section 10. An omitted start-work comment is valid. A supplied start-work comment must meet the comment rules. |
| BR-014 | Bonus | Check authorization, ticket status, and target operator eligibility before checking for duplicate assignment. If the eligible ticket already has that assignee, tell the actor it is already assigned to that operator and leave all ticket data, history, and notifications unchanged. |

## 9. History and Traceability

Each entry identifies its ticket, selected actor, event type, and UTC timestamp. The reporter, current assignee, and event actor are separate references. For assignment, the actor and new assignee may be the same operator or different operators. The actor on a status change must be the current assignee at the time of the change.

| Event | Class | Additional recorded values |
| --- | --- | --- |
| Ticket created | Approved | Initial status Pending, with no previous status |
| Work started | Challenge | Previous and new status, plus the optional start-work comment when supplied |
| Ticket resolved | Approved | Previous and new status, plus the diagnosis in this same event |
| Operator assigned | Bonus | New assignee, with no previous assignee |
| Operator reassigned | Bonus | Previous and new assignee |
| Comment added | Challenge | Comment text |

The shortest successful lifecycle has four events in order. The reporter creates the ticket, an operator assigns it, the assignee starts work, and the assignee resolves it. Reassignments and standalone comments add their own events. A start-work comment and the resolution diagnosis stay in their respective status events. Show the committed history chronologically after a reload and preserve earlier attribution after reassignment.

## 10. Data Integrity

- **Challenge.** Ticket to History is one-to-many. Each history entry references one existing ticket. Reject orphan history records through referential integrity.
- **Approved.** A ticket references an existing reporter as its owner and may reference an existing operator as assignee. The history actor references an existing user. Assignment events preserve valid references to previous and new operators when present. Enforce role eligibility as well as reference existence.
- **Approved.** Roll back the full write if creation, transition, assignment, or reassignment cannot record its required event. The status-transition procedure checks the current persisted status and assignee, writes the new status, and appends history as one atomic operation. Concurrent requests must preserve BR-011.
- **Approved.** Preserve event attribution and historical values when the current assignee or status changes. Backend enforcement applies even when a user bypasses the frontend.
- **Approved.** Persist demo sessions in MySQL and invalidate the old session when switching.

### Field validation

Apply the following approved character limits. The minimum and maximum are inclusive. A value one character below or above the applicable limits is invalid. The frontend guides input, the backend enforces the rules for every request, and the database design must support the same limits and record requirements, including required data in stored procedure writes.

| Field | Minimum | Maximum | Required when |
| --- | ---: | ---: | --- |
| Title | 3 | 150 | Creating a ticket |
| Equipment or asset identifier | 1 | 100 | Creating a ticket |
| Description | 10 | 2,000 | Creating a ticket |
| Diagnosis | 5 | 2,000 | Resolving a ticket |
| Comment | 1 | 1,000 | Adding a standalone comment or supplying an optional start-work comment |

## 11. Non-Functional Requirements

| ID | Class | Requirement |
| --- | --- | --- |
| NFR-001 | Approved | Make the creation form, board or list, details, and history usable on mobile and desktop. Label statuses and actions clearly and provide meaningful loading, empty, and error states. |
| NFR-002 | Challenge | Separate responsibilities and keep business rules outside controllers. |
| NFR-003 | Approved | Use the project layering in Section 3 and preserve consistent state and traceability under successful, failed, and concurrent writes. |
| NFR-004 | Approved | Store the selected persona in MySQL. Use an HttpOnly host-only sid cookie with Path=/, SameSite=Lax and Secure over HTTPS. Require X-CSRF-Token on every write and enforce role checks on the server. |
| NFR-005 | Challenge | Validate inputs on the backend and return controlled errors for invalid requests. Use environment variables for sensitive configuration and keep secrets out of source and logs. |
| NFR-006 | Challenge | Use English for code identifiers, functions, comments, commit messages, the README, and API documentation. |
| NFR-007 | Approved | Use English for all application text and project deliverables. |
| NFR-008 | Challenge | Provide a publicly reachable deployed application and an accessible public source repository. Document reproducible local setup and justify the selected stack in the English README. |

## 12. Bonus Features

| Feature | Approved behavior | Decision |
| --- | --- | --- |
| Operator assignment | Follow BR-006 and BR-014. Show the current assignee and record actual changes in history. | OD-01 through OD-05 and OD-10 |
| Status and date filters | Allow status, start date, and end date filters independently or in combination. Combined filters return tickets that meet all selected conditions. Clearing filters restores the user's authorized view. | OD-06 |
| Simulated notifications | Populate the notification bell from recent committed ticket history. Apply the recipients below and show only information the recipient may access. | OD-07 |

**Date bounds.** Filter by the ticket creation timestamp, stored in UTC. Treat selected dates as calendar dates in the viewer's local time zone. Convert the start date's local midnight to an inclusive UTC lower bound and the local midnight after the end date to an exclusive UTC upper bound before querying. Both selected calendar days are included, even across a daylight saving time change. A missing bound leaves that side unrestricted. Reject invalid dates or a start date later than the end date with controlled validation feedback. A start date equal to the end date selects one local day. Apply visibility checks to every filtered query.

| Committed event | Notification recipient |
| --- | --- |
| Work started or ticket resolved | Ticket reporter |
| Operator assigned or reassigned | Operator named as the new assignee in the event |

The actor gets a success toast for a committed action, a no-change message for duplicate assignment, and controlled error feedback for a failure. If the actor is also the notification recipient, show the confirmation toast without a duplicate bell item for that event. Failures and duplicate assignments produce no new bell item.

## 13. Acceptance Criteria

Use separate reporter and operator accounts to exercise ownership and attribution. For a rejected write, compare ticket values and history before and after the request. For overlapping writes, check the final state, actor permissions at commit time, and the order and number of committed events.

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-001 | Fresh browser | Open the app | Alex’s board appears directly. |
| AC-002 | Alex selected | Choose Jordan | Operator board replaces the reporter view. |
| AC-003 | Active session | Submit an unknown identity or role field | Return 422 without changing selection. |
| AC-004 | Active session | Switch identity | Clear old drafts, selections and cached results. |
| AC-005 | No session cookie | Request tickets without opening the demo | Return 401. Opening the board initializes a session. |
| AC-006 | A selected reporter with valid required fields | The reporter submits a new ticket | One unassigned Pending ticket with a unique ID, UTC creation timestamp, and the selected owner is committed with one creation event. |
| AC-007 | A reporter preparing a ticket | The reporter submits each required field in turn as missing, non-text, empty, or whitespace-only | Each request returns a controlled validation error and writes neither ticket nor history. |
| AC-008 | A ticket owned by a different reporter | A reporter lists tickets or requests that ticket's detail, history, or comment action directly | The list excludes the ticket. Direct requests are denied without disclosing ticket data or writing history. |
| AC-009 | Tickets owned by two reporters and no active filters | An operator opens the ticket view | Tickets from both reporters are visible, including details and history. |
| AC-010 | A Pending ticket with an assigned operator | The assignee starts work with the comment omitted, then repeats the scenario on a separate ticket with a valid comment | Each ticket becomes In Progress. Its single start event records the status change, actor, and comment if supplied. |
| AC-011 | An In Progress ticket with an assigned operator | The assignee resolves the ticket with a valid diagnosis | The ticket becomes Resolved and exactly one status event records the diagnosis and actor. |
| AC-012 | An In Progress ticket with an assigned operator | The assignee tries a missing, empty, whitespace-only, or four-character diagnosis | Each request is rejected and the ticket and history are unchanged. |
| AC-013 | A Pending ticket with an assigned operator | The assignee requests Resolved directly with a valid diagnosis | The request is rejected and the ticket and history are unchanged. |
| AC-014 | An assigned ticket in In Progress or Resolved | Its assignee tries In Progress to Pending, Resolved to Pending, and Resolved to In Progress in the applicable states | Each reverse or reopening request is rejected and the ticket and history are unchanged. |
| AC-015 | An assigned ticket in each of the three statuses | The assignee requests its current status again | Every same-status request is rejected with no new history. |
| AC-016 | One visible Pending ticket and one visible In Progress ticket | Their reporter or an operator adds a valid comment to each | Each comment adds exactly one event recording the actor and text. Both statuses stay the same. |
| AC-017 | A visible Resolved ticket | Its reporter or an operator adds a comment | The comment appears in history and the ticket remains Resolved. |
| AC-018 | An unassigned Pending ticket and two existing operators | One operator assigns the other | The assignee is visible, the status remains Pending, and one history event records the new assignee and actor. |
| AC-019 | A Pending ticket assigned to one operator | Another operator reassigns it to a different assignee | The new assignee is visible, the status remains Pending, and one event records both assignees, the actor, and UTC timestamp. |
| AC-020 | An existing ticket | An operator submits a reporter as assignee | The request is rejected and the assignee, status, and history are unchanged. |
| AC-021 | A reporter owns a Pending ticket | The reporter directly requests In Progress | The request is denied and the ticket and history are unchanged. |
| AC-022 | A disposable test database and valid creation, transition, assignment, and reassignment requests | Force the required history insert to fail for each operation in turn | No ticket survives failed creation. The prior status survives a failed transition and the prior assignee survives a failed assignment or reassignment. Each operation reports failure with no committed event or notification. |
| AC-023 | One Pending ticket with an assigned operator | Two start-work requests from that assignee overlap | Exactly one succeeds, the other is rejected, and one start event is committed. |
| AC-024 | Visible tickets in multiple statuses plus an inaccessible ticket that matches the filter | A reporter filters by one status | Only accessible tickets with that status appear. Clearing the filter restores the authorized view. |
| AC-025 | A reporter in a non-UTC time zone with own tickets just before, at, and just after the two UTC boundaries, plus a matching ticket owned by another reporter | The reporter filters by start date only, end date only, and both dates, then combines dates with status and clears the filters | The lower instant is included and the upper instant is excluded when their bounds apply. Equal dates select one local day, including on a daylight saving change. Combined filters match all conditions, no other reporter's ticket appears, and clearing restores the reporter's full view. |
| AC-026 | A reporter's ticket and its current assignee | The assignee starts and resolves it, then attempts a rejected transition | The reporter's bell shows both committed changes. The actor gets a toast for each success and error feedback for the rejection. No bell item is added for the rejection, and an unrelated reporter sees none of these events. |
| AC-027 | One ticket created, assigned once, started, and resolved, and a second ticket with additional comments or reassignment | An authorized user reloads both detail views | The first ticket shows exactly four events in that order, with diagnosis in the resolution event. The second preserves its additional events, all recorded values and actors, and any start-work comment in the start event. |
| AC-028 | Existing history and a user allowed to view it | The user attempts to edit or delete an event, including by direct request | The operation is denied or unavailable and history is unchanged. |
| AC-029 | A reporter and an operator with access to a ticket | The reporter attempts assignment and the operator attempts ticket creation | Both requests are denied and no ticket or history changes. |
| AC-030 | An existing ticket | Either role attempts to delete it | Deletion is denied or unavailable and the ticket and history are preserved. |
| AC-031 | A test database without a ticket for the history entry | An orphan history insert is attempted | Referential integrity rejects the insert. |
| AC-032 | A ticket assigned to an operator | The assignee submits an unknown target status | The backend returns a controlled error and leaves the ticket and history unchanged. |
| AC-033 | A public deployment, public repository, and clean local environment | An evaluator opens the public app, tries both demo roles, and follows the English README from a fresh clone | The deployed workflow can be exercised in both roles and the local project runs using the documented setup. |
| AC-034 | An unassigned Pending ticket, then a Pending ticket assigned to a different operator | A selected operator who is not the assignee requests In Progress in each case | Both requests are denied and the status, assignment, and history are unchanged. |
| AC-035 | An unassigned Pending ticket | An operator assigns it to themselves | It stays Pending. One assignment event names the operator as both actor and assignee. The operator sees a confirmation toast and no duplicate bell item. |
| AC-036 | An In Progress ticket assigned to one operator | Another operator reassigns it to a different assignee, then the old and new assignees try to resolve it in that order | Reassignment preserves status and records both assignees, actor, and UTC timestamp. The old assignee's request is rejected with no history change. The new assignee can resolve with a valid diagnosis. Existing events retain their original actors. |
| AC-037 | A Resolved ticket with a final assignee | An operator submits a different assignee and then the current assignee | Both requests are denied before duplicate handling. The final assignee, status, history, and bell events stay unchanged. |
| AC-038 | A Pending or In Progress ticket with an assignee | An operator submits the existing assignee again | The actor sees that the ticket is already assigned to that operator. The request writes nothing and adds no history or bell item. |
| AC-039 | An In Progress ticket assigned to a different operator | Another operator attempts resolution with a valid diagnosis | The request is rejected and status and history are unchanged. |
| AC-040 | A ticket assigned to an operator who can start it or resolve it | A reassignment to a different operator and a transition by the current assignee overlap | If reassignment commits first, the former assignee's transition is rejected. If the transition commits first, a subsequent reassignment is allowed after a start and rejected after resolution. History reflects only committed writes in their effective order. |
| AC-041 | A valid session cookie without valid CSRF proof on a protected write | The client sends a state-changing request | The backend denies it and commits no ticket or history change. |
| AC-042 | A selected user with access to the ticket list | The user sends an invalid calendar date or a start date later than the end date | Filtering returns controlled validation feedback. No broadened or unauthorized result is returned. |
| AC-043 | An open ticket and two operators | One operator assigns or reassigns the ticket to the other, then tries a rejected assignment | The new assignee sees the committed event in the bell and the actor sees confirmation. The rejected assignment yields error feedback and adds no bell item. |
| AC-044 | Otherwise valid creation, resolution, standalone comment, and start-with-comment requests | For each applicable field, submit a nonblank value at its minimum, maximum, one character below minimum, and one character above maximum from Section 10 | Both boundary values are accepted. Both out-of-range values are rejected with controlled feedback and no write. For a minimum of one, the below-minimum case is an empty string. |
| AC-045 | Otherwise valid requests for each required text field and the optional start-work comment | Supply a non-text value, an empty string, or whitespace only. Also omit each required field in turn | The backend rejects each invalid request with no ticket or history change. Omission of the optional start-work comment is covered by AC-010. |
| AC-046 | Jordan selected | Reload | Jordan remains selected. |
| AC-047 | Idle for 30 minutes | Attempt a write | Reject the write. Restore Alex on fresh bootstrap. |
| AC-048 | Active for 29 minutes | Read tickets | Extend only the idle deadline. |
| AC-049 | Eight hours elapsed | Read tickets | Require a new session. |
| AC-050 | Expired session | Restore the board | Never replay the previous write. |
| AC-051 | A ticket exists | Switch persona | No ticket event is added. |
| AC-052 | Active selection | Choose another identity | Rotate session identifier and proof. |
| AC-053 | Current identity | Select it again | Preserve session and proof. |
| AC-054 | Two independent browser contexts | Switch in one | The other keeps its own selection. |
| AC-055 | Active session | Switch without valid proof | Return 403 without changing selection. |

## 14. Requirements Traceability Matrix

The challenge applies its acceptance gates before scoring. The base rubric totals 100 points, with 70 required to pass. Demo personas and role checks are approved additional scope (FR-001 through FR-003 and NFR-004). The original rubric allocates no separate points to them.

| Rubric | Criteria and evidence | Points |
| --- | --- | ---: |
| R2.1 | Creation form and status board or list. FR-004 through FR-007, AC-006 and AC-009. | 10 |
| R2.2 | Valid backend transitions. FR-008, Section 7, AC-010 and AC-011. | 16 |
| R2.3 | Invalid transition rejection. BR-003 and BR-004, AC-012 through AC-015, AC-021, AC-032, AC-034, and AC-039. | 10 |
| R2.4 | Ticket-to-History referential integrity. BR-009, Section 10 and AC-031. | 10 |
| R2.5 | Stored procedure for status and history. BR-009 through BR-011, Section 10, AC-022, AC-023, and AC-040. | 8 |
| R2.6 | Persistent event and comment history. FR-010, Section 9, AC-016, AC-017 and AC-027. | 8 |
| R2.7 | Separation of responsibilities. NFR-002 and NFR-003, supported by architecture and source review. | 8 |
| R2.8 | Sequence diagram for creation and transition. Section 3, FR-005, FR-008 and BR-010 define the flows it must represent. | 8 |
| R2.9 | Ticket and History ERD. Section 3, BR-009 and Section 10 define the relationships it must represent. | 6 |
| R2.10 | Public deployment. NFR-008 and AC-033. | 8 |
| R2.11 | Public frontend, backend, and procedure source. Section 3, NFR-008 and AC-033. | 4 |
| R2.12 | Clear README and English code. NFR-006, NFR-008 and AC-033, plus source and commit review. | 4 |
| **Total** | | **100** |

| Original bonus feature | Requirements and evidence |
| --- | --- |
| Operator assignment | FR-011, BR-006, BR-014, AC-018 through AC-020 and AC-035 through AC-038 |
| Status and date filters | FR-012, AC-024, AC-025, and AC-042 |
| Simulated status-change notification | FR-013, BR-012, AC-026 and AC-043. The project also shows assignment events in the same bell. |

The brief awards up to 10 bonus points across these features.

## 15. Out-of-Scope Features

- Public registration, password recovery, email verification, third-party authentication, user administration screens, and additional roles.
- Operator ticket creation, reopening resolved tickets, ticket deletion, and history editing or deletion.
- External email, SMS, external messaging providers, WebSockets, dedicated notification tables, and persistent read/unread tracking.

## 16. Approved Design Decisions

These are approved project decisions. Their original identifiers are retained for traceability.

| ID | Decision | Approved outcome |
| --- | --- | --- |
| OD-01 | Assignment before work | Creation leaves the ticket unassigned in Pending with a creation event. Assign an operator before starting work. Assignment preserves status. |
| OD-02 | Transition authority | Only the current assigned operator can start or resolve. Check the current assignee and status atomically. Other operators retain view, comment, and eligible assignment permissions. |
| OD-03 | Self-assignment | An operator can assign an eligible ticket to themselves or another existing operator. Record the action with its selected actor. |
| OD-04 | Reassignment | Allow reassignment in Pending and In Progress. Preserve status, transfer transition authority, and record both assignees, actor, and UTC timestamp atomically with the change. |
| OD-05 | Resolved tickets | Freeze assignment and disallow reopening. Authorized users retain read, history, and comment access. |
| OD-06 | Date filters | Use ticket creation dates in the viewer's local calendar. Convert inclusive start midnight and exclusive midnight after the end date to UTC before querying. |
| OD-07 | Simulated notifications | Use committed history in an in-app bell for the reporter on start or resolution and the new assignee on assignment or reassignment. Give the actor separate feedback and suppress duplicate feedback when actor and recipient coincide. |
| OD-08 | Demo access | Default to Alex. Retain selection for 30 minutes idle or eight hours maximum. Switching personas rotates the MySQL-backed session and CSRF proof. |
| OD-09 | Field limits | Apply the inclusive character limits and required-field rules in Section 10, including validation of a supplied start-work comment. |
| OD-10 | Duplicate assignment | On an eligible ticket, return a controlled no-change result when the target is already assigned. Write no data and produce no history or notification. |
