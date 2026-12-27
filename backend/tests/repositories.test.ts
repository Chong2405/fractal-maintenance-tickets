import { expect, it, vi } from "vitest";
import type { Database } from "../src/repositories/database.ts";
import { userRepository } from "../src/repositories/users.ts";
import { ticketRepository } from "../src/repositories/tickets.ts";
import { ticketProcedures } from "../src/repositories/procedures.ts";
import { historyRepository } from "../src/repositories/history.ts";

const reporter = { id: 1, role: "REPORTER" } as const;
const operator = { id: 3, role: "OPERATOR" } as const;
const user = {
  ...reporter,
  display_name: "Owner",
  password_hash: "invalid-hash",
};
const ticket = {
  id: 5,
  reporter_id: 1,
  reporter_name: "Owner",
  assignee_id: null,
  assignee_name: null,
  title: "Fan",
  asset_code: "F",
  description: "Broken fan",
  status: "PENDING",
  created_at: "2026-12-26 00:00:00.000123",
};
const event = {
  id: "9007199254740993",
  ticket_id: 5,
  actor_id: 3,
  actor_name: "Sam",
  actor_role: "OPERATOR",
  event_type: "REASSIGNED",
  previous_status: null,
  new_status: null,
  previous_assignee_id: 3,
  previous_name: "Sam",
  new_assignee_id: 4,
  new_name: "Alex",
  comment_text: null,
  diagnosis: null,
  occurred_at: "2026-12-26 15:31:00.123456",
};
function database(result: unknown) {
  return {
    execute: vi.fn<Database["execute"]>().mockResolvedValue([result, []]),
  };
}
const packet = { fieldCount: 0 };
const callResult = (row: unknown) => [[row], packet];

it("keeps password hashes outside all public objects", async () => {
  const db = database([user]);
  const users = userRepository(db);
  const summary = { ...reporter, displayName: "Owner" };
  expect(await users.findForAuthentication("test@example.invalid")).toEqual({
    user: summary,
    passwordHash: user.password_hash,
  });
  expect(db.execute).toHaveBeenCalledWith(
    expect.stringContaining("WHERE email = ?"),
    ["test@example.invalid"],
  );
  expect(await users.findById(1)).toEqual(summary);
  expect(db.execute.mock.lastCall?.[0]).not.toContain("password_hash");
  db.execute.mockResolvedValue([
    [{ ...operator, display_name: "Sam", password_hash: "invalid-hash" }],
    [],
  ]);
  expect(await users.listOperators()).toEqual([
    { ...operator, displayName: "Sam" },
  ]);
  expect(db.execute).toHaveBeenCalledWith(
    expect.stringContaining(
      "WHERE role = 'OPERATOR' ORDER BY display_name, id",
    ),
    [],
  );
});

it("binds create and transition arguments in SQL signature order", async () => {
  const db = database(callResult({ ticket_id: 5 }));
  const writes = ticketProcedures(db);
  const title = "Fan's ? sensor";
  expect(
    await writes.create(1, {
      title,
      assetCode: "F",
      description: "Broken fan",
    }),
  ).toEqual({ ticketId: 5 });
  await writes.transition(3, 5, { targetStatus: "IN_PROGRESS" });
  await writes.transition(3, 5, {
    targetStatus: "IN_PROGRESS",
    comment: "Note",
  });
  await writes.transition(3, 5, {
    targetStatus: "RESOLVED",
    diagnosis: "Fixed",
  });
  const sql = "CALL sp_transition_ticket(?, ?, ?, ?, ?)";
  expect(db.execute.mock.calls).toEqual([
    ["CALL sp_create_ticket(?, ?, ?, ?)", [1, title, "F", "Broken fan"]],
    [sql, [3, 5, "IN_PROGRESS", null, null]],
    [sql, [3, 5, "IN_PROGRESS", "Note", null]],
    [sql, [3, 5, "RESOLVED", null, "Fixed"]],
  ]);
});

it.each([0, 1])("converts assignment flag %i to boolean", async (changed) => {
  const db = database(callResult({ ticket_id: 5, changed }));
  expect(await ticketProcedures(db).assign(3, 5, 4)).toEqual({
    ticketId: 5,
    changed: changed === 1,
  });
  expect(db.execute).toHaveBeenCalledWith(
    "CALL sp_assign_ticket(?, ?, ?)",
    [3, 5, 4],
  );
});

it("returns a decimal comment ID without rounding", async () => {
  const db = database(callResult({ history_id: event.id }));
  expect(await ticketProcedures(db).addComment(3, 5, "Note")).toEqual({
    historyId: event.id,
  });
  expect(db.execute).toHaveBeenCalledWith(
    "CALL sp_add_ticket_comment(?, ?, ?)",
    [3, 5, "Note"],
  );
});

it("rejects malformed result sets and non-binary flags", async () => {
  const row = { ticket_id: 5, changed: 1 };
  for (const result of [
    null,
    [],
    [[], packet],
    [[row, row], packet],
    [[row]],
    [[row], null],
    callResult({ ticket_id: 5 }),
    callResult({ ...row, changed: "0" }),
    callResult({ ...row, changed: 2 }),
    callResult({ ...row, ticket_id: -1 }),
  ]) {
    await expect(
      ticketProcedures(database(result)).assign(3, 5, 4),
    ).rejects.toMatchObject({ code: "DATABASE_FAILURE" });
  }
});

it.each([9007199254740992, "01", "9223372036854775808", null])(
  "rejects malformed history ID %s",
  async (value) => {
    const db = database(callResult({ history_id: value }));
    await expect(
      ticketProcedures(db).addComment(3, 5, "Note"),
    ).rejects.toMatchObject({ code: "DATABASE_FAILURE" });
  },
);

it("sanitizes unexpected errors from reads and writes", async () => {
  const db = database([]);
  db.execute.mockRejectedValue({
    errno: 1045,
    sql: "private statement",
    message: "private detail",
  });
  for (const op of [
    () => userRepository(db).findById(1),
    () => ticketProcedures(db).assign(3, 5, 4),
  ]) {
    await expect(op()).rejects.toMatchObject({
      code: "DATABASE_FAILURE",
      httpStatus: 500,
      message: "Database operation failed",
    });
  }
});

it("restricts reporter reads and preserves unassigned tickets and UTC microseconds", async () => {
  const db = database([ticket]);
  const tickets = ticketRepository(db);
  expect(await tickets.findById(reporter, 5)).toEqual({
    id: 5,
    reporter: { ...reporter, displayName: "Owner" },
    assignee: null,
    title: "Fan",
    assetCode: "F",
    description: "Broken fan",
    status: "PENDING",
    createdAt: "2026-12-26T00:00:00.000123Z",
  });
  expect(db.execute).toHaveBeenCalledWith(
    expect.stringContaining("t.id = ? AND t.reporter_id = ?"),
    [5, 1],
  );
  db.execute.mockResolvedValue([[], []]);
  expect(await tickets.findById(reporter, 6)).toBeNull();
  expect(await tickets.list(operator)).toEqual([]);
  expect(db.execute.mock.lastCall?.[0]).not.toContain("t.reporter_id = ?");
});

it("binds half-open UTC bounds independently and combines filters before ordering", async () => {
  const db = database([]);
  const tickets = ticketRepository(db);
  const createdFrom = "2026-12-26T10:00:00.000001Z",
    createdBefore = "2026-12-27T10:00:00Z";
  await tickets.list(reporter, {
    status: "RESOLVED",
    createdFrom,
    createdBefore,
  });
  expect(db.execute).toHaveBeenCalledWith(
    expect.stringMatching(
      /t.reporter_id = \? AND t.status = \? AND t.created_at >= \? AND t.created_at < \?\s+ORDER BY t.created_at DESC, t.id DESC/,
    ),
    [1, "RESOLVED", "2026-12-26 10:00:00.000001", "2026-12-27 10:00:00"],
  );
  await tickets.list(operator, { createdBefore });
  expect(db.execute.mock.lastCall?.[1]).toEqual(["2026-12-27 10:00:00"]);
  await tickets.list(operator, { createdFrom });
  expect(db.execute.mock.lastCall?.[1]).toEqual(["2026-12-26 10:00:00.000001"]);
});

it("reads both historical assignees, preserves event precision and scopes individual reads", async () => {
  const db = database([event]);
  const history = historyRepository(db);
  const rows = await history.list(reporter, 5);
  expect(rows).toEqual([
    {
      id: event.id,
      ticketId: 5,
      actor: { ...operator, displayName: "Sam" },
      eventType: "REASSIGNED",
      previousStatus: null,
      newStatus: null,
      previousAssignee: { ...operator, displayName: "Sam" },
      newAssignee: { id: 4, displayName: "Alex", role: "OPERATOR" },
      comment: null,
      diagnosis: null,
      occurredAt: "2026-12-26T15:31:00.123456Z",
    },
  ]);
  expect(db.execute).toHaveBeenCalledWith(
    expect.stringMatching(
      /t.reporter_id = \?\s+ORDER BY h.occurred_at ASC, h.id ASC/,
    ),
    [5, 1],
  );
  db.execute.mockResolvedValue([[], []]);
  expect(await history.findById(reporter, 5, event.id)).toBeNull();
  expect(db.execute.mock.lastCall?.[1]).toEqual([5, event.id, 1]);
  expect(await history.list(reporter, 5)).toBeNull();
});

it("filters eligible non-self events before limiting notifications", async () => {
  const db = database([]);
  const history = historyRepository(db);
  await history.notifications(operator);
  await history.notifications(reporter);
  expect(db.execute.mock.calls[0]?.[0]).toContain(
    "h.event_type IN ('ASSIGNED', 'REASSIGNED') AND h.new_assignee_id = ?",
  );
  expect(db.execute.mock.calls[1]?.[0]).toContain(
    "h.event_type = 'STATUS_CHANGED' AND t.reporter_id = ?",
  );
  for (const [sql, params] of db.execute.mock.calls) {
    expect(sql).toMatch(
      /WHERE h.actor_id <> \? AND .*\s+ORDER BY h.occurred_at DESC, h.id DESC LIMIT 20/,
    );
    expect(params[0]).toBe(params[1]);
  }
});
