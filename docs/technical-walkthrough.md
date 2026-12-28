# Maintenance Tickets committee walkthrough

## Four-minute local demo

Use the [local startup instructions](../README.md). Prepare separate browser profiles for Alex and Jordan so their session cookies stay independent. Use synthetic data and keep the environment file off screen.

1. **0:00–0:50 · Report.** As Alex, create “Pump vibration” for asset P-17 and describe when the vibration starts. Note the ID. Show Pending, no assignee and one CREATED event. Alex sees only Alex’s tickets.
2. **0:50–1:40 · Assign.** As Jordan, locate the same ID across the operator board. Assign it to Jordan. Explain that assignment changes who may act while status stays Pending. Only the current assignee can start or resolve work.
3. **1:40–2:40 · Repair.** Start work. Show why a blank diagnosis cannot resolve the ticket. Enter “Worn bearing caused shaft vibration” and resolve. The diagnosis must contain 5–2,000 Unicode code points and at least one non-whitespace character. Open history and point to the diagnosis inside the second status event.
4. **2:40–3:25 · Verify persistence.** Add a separate comment, “Checked again after ten minutes.” Return to Alex, refresh, open the bell and filter by Resolved and today’s creation date. Reopen the ticket. Expect CREATED, ASSIGNED, STATUS_CHANGED, STATUS_CHANGED and COMMENTED in order.
5. **3:25–4:00 · Explain handoff.** On a separate In Progress example, transfer work from Jordan to Morgan. Status stays unchanged. Jordan may comment but loses authority to resolve. Morgan receives the assignment notification. Keep this extra event separate from the five-event example.

## Trace one transition

Follow the [sequence diagram](diagrams/sequence.png) from the [React UI](../frontend/src/App.tsx) to `POST /api/tickets/:ticketId/transitions`. The [Express app](../backend/src/app.ts) and [ticket router](../backend/src/routes/tickets.ts) apply session and CSRF checks. The [controller](../backend/src/controllers/tickets.ts) validates HTTP input. The [service](../backend/src/services/tickets.ts) calls [sp_transition_ticket](../database/procedures/003_transition_ticket.sql) through the [repository](../backend/src/repositories/procedures.ts), then reads the committed ticket.

The procedure locks the ticket with `SELECT ... FOR UPDATE`, checks current state and assignment, updates the ticket and inserts one history row in the same transaction. A history failure rolls back the update. A rejected skip, reversal or repeat adds no event. A later comment is its own transaction.

## Interview questions

**What if two requests race?** Both writers need the same ticket lock. A duplicate start sees In Progress after the first commit and fails with 409. If reassignment wins, the former assignee’s resolution fails with 403. If resolution wins, reassignment fails with 409. Checking only the browser’s copy would leave a race.

**Can a reporter guess another ticket ID?** [Scoped reads](../backend/src/repositories/tickets.ts) use the signed-in identity. Another reporter’s ticket is hidden even by direct ID. History and comments follow the same visibility boundary. [Session checks](../backend/src/middleware/auth.ts) enforce [limits](../backend/src/config/session.ts) of 30 minutes idle and eight hours absolute. Activity extends only the idle deadline. Logout invalidates the server session.

**What regression escaped the first route implementation?** Mounting operator lookup inside the ticket router produced `/api/tickets/operators`. The client contract calls for `GET /api/operators`. The fix registered it at the application level. [HTTP regression tests](../backend/tests/tickets.test.ts) cover 200 for an operator, 403 for a reporter and 401 without authentication. The old path now fails ticket ID validation with 400.

**Why Node.js?** I chose Express for explicit middleware and a shared TypeScript toolchain with React. The brief listed .NET and Python. I understood from organizer guidance that the choice was flexible, though written approval remains unverified.

**What remains unproven?** Local Edge and MySQL runs demonstrate the connected workflow. Public HTTPS access, production cookie behavior, Railway database connectivity and external demo access still need verification.
