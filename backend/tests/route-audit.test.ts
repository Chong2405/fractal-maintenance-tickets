import request from "supertest";
import { it, vi } from "vitest";
import type { Database } from "../src/repositories/database.ts";
import {
  setup,
  chooseActor,
  reporter,
  operator,
  operatorEmail,
  select,
} from "./auth-fixture.ts";

it("exercises all twelve documented operations on the composed app", async () => {
  const execute = vi.fn<Database["execute"]>();
  const f = setup(false, [], { execute });
  await request(f.app).get("/api/health").expect(200, { status: "ok" });
  const a = await chooseActor(f);
  const b = await chooseActor(f, operatorEmail);
  await request(f.app)
    .get("/api/demo/session")
    .set("Cookie", a.active.cookie)
    .expect(200);
  execute.mockResolvedValueOnce([
    [{ id: 2, display_name: "Operator", role: "OPERATOR" }],
    [],
  ]);
  await request(f.app)
    .get("/api/operators")
    .set("Cookie", b.active.cookie)
    .expect(200, [operator]);
  const row = {
    id: 9,
    title: "Fixture ticket",
    asset_code: "A-1",
    description: "Fixture description",
    status: "PENDING",
    created_at: "2026-12-27 00:00:00.123456",
    reporter_id: 1,
    reporter_name: "Reporter",
    assignee_id: null,
    assignee_name: null,
  };
  const call = (id = 9) => [[{ ticket_id: id }], { fieldCount: 0 }];
  const publicTicket = {
    id: 9,
    title: row.title,
    assetCode: row.asset_code,
    description: row.description,
    status: "PENDING",
    createdAt: "2026-12-27T00:00:00.123456Z",
    reporter,
    assignee: null,
  };
  execute
    .mockResolvedValueOnce([call(), []])
    .mockResolvedValueOnce([[row], []]);
  await request(f.app)
    .post("/api/tickets")
    .set("Cookie", a.active.cookie)
    .set("X-CSRF-Token", a.active.token)
    .send({
      title: row.title,
      assetCode: row.asset_code,
      description: row.description,
    })
    .expect(201, publicTicket);
  execute.mockResolvedValueOnce([[row], []]);
  await request(f.app)
    .get("/api/tickets")
    .set("Cookie", a.active.cookie)
    .expect(200, [publicTicket]);
  execute.mockResolvedValueOnce([[row], []]);
  await request(f.app)
    .get("/api/tickets/9")
    .set("Cookie", a.active.cookie)
    .expect(200, publicTicket);
  const assigned = { ...row, assignee_id: 2, assignee_name: "Operator" };
  execute
    .mockResolvedValueOnce([
      [[{ ticket_id: 9, changed: 1 }], { fieldCount: 0 }],
      [],
    ])
    .mockResolvedValueOnce([[assigned], []]);
  await request(f.app)
    .put("/api/tickets/9/assignee")
    .set("Cookie", b.active.cookie)
    .set("X-CSRF-Token", b.active.token)
    .send({ operatorId: 2 })
    .expect(200, {
      changed: true,
      ticket: { ...publicTicket, assignee: operator },
    });
  execute
    .mockResolvedValueOnce([call(), []])
    .mockResolvedValueOnce([[{ ...assigned, status: "IN_PROGRESS" }], []]);
  await request(f.app)
    .post("/api/tickets/9/transitions")
    .set("Cookie", b.active.cookie)
    .set("X-CSRF-Token", b.active.token)
    .send({ targetStatus: "IN_PROGRESS" })
    .expect(200, {
      ...publicTicket,
      status: "IN_PROGRESS",
      assignee: operator,
    });
  const event = {
    id: "9007199254740993",
    ticket_id: 9,
    actor_id: 1,
    actor_name: "Reporter",
    actor_role: "REPORTER",
    event_type: "CREATED",
    previous_status: null,
    new_status: "PENDING",
    previous_assignee_id: null,
    previous_name: null,
    new_assignee_id: null,
    new_name: null,
    comment_text: null,
    diagnosis: null,
    occurred_at: "2026-12-27 00:00:00.123456",
  };
  const publicEvent = {
    id: event.id,
    ticketId: 9,
    actor: reporter,
    eventType: "CREATED",
    previousStatus: null,
    newStatus: "PENDING",
    previousAssignee: null,
    newAssignee: null,
    comment: null,
    diagnosis: null,
    occurredAt: "2026-12-27T00:00:00.123456Z",
  };
  execute.mockResolvedValueOnce([[event], []]);
  await request(f.app)
    .get("/api/tickets/9/history")
    .set("Cookie", a.active.cookie)
    .expect(200, [publicEvent]);
  const comment = {
    ...event,
    event_type: "COMMENTED",
    new_status: null,
    comment_text: "Confirmed",
  };
  execute
    .mockResolvedValueOnce([
      [[{ history_id: event.id }], { fieldCount: 0 }],
      [],
    ])
    .mockResolvedValueOnce([[comment], []]);
  await request(f.app)
    .post("/api/tickets/9/comments")
    .set("Cookie", a.active.cookie)
    .set("X-CSRF-Token", a.active.token)
    .send({ comment: "Confirmed" })
    .expect(201, {
      ...publicEvent,
      eventType: "COMMENTED",
      newStatus: null,
      comment: "Confirmed",
    });
  const notification = {
    ...event,
    actor_id: 2,
    actor_name: "Operator",
    actor_role: "OPERATOR",
    event_type: "STATUS_CHANGED",
    previous_status: "PENDING",
    new_status: "IN_PROGRESS",
  };
  execute.mockResolvedValueOnce([[notification], []]);
  await request(f.app)
    .get("/api/notifications")
    .set("Cookie", a.active.cookie)
    .expect(200, [
      {
        ...publicEvent,
        actor: operator,
        eventType: "STATUS_CHANGED",
        previousStatus: "PENDING",
        newStatus: "IN_PROGRESS",
      },
    ]);
  await select(f, a.active, "casey").expect(200);
  await request(f.app)
    .get("/api/tickets")
    .set("Cookie", a.active.cookie)
    .expect(401);
});
