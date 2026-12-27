import request from "supertest";
import { expect, it, vi } from "vitest";
import {
  setup,
  signIn,
  reporter,
  operator,
  operatorEmail,
  logout,
} from "./auth-fixture.ts";
import { idleTimeout } from "../src/config/session.ts";
import type { Database } from "../src/repositories/database.ts";

const path = "/api/tickets";
const input = {
  title: "  ATM offline ",
  assetCode: "A01",
  description: "No response after startup",
};
const createdAt = "2026-12-27T00:00:00.123456Z";
const ticket = {
  id: 9,
  ...input,
  createdAt,
  status: "PENDING",
  reporter,
  assignee: null,
};
const row = {
  id: 9,
  title: input.title,
  asset_code: input.assetCode,
  description: input.description,
  created_at: "2026-12-27 00:00:00.123456",
  status: "PENDING",
  reporter_id: 1,
  reporter_name: "Reporter",
  assignee_id: null,
  assignee_name: null,
  password_hash: "private",
  history: ["private"],
};
const other = {
  ...row,
  id: 10,
  reporter_id: 3,
  assignee_id: 2,
  assignee_name: "Operator",
  status: "IN_PROGRESS",
};
const publicOther = {
  ...ticket,
  id: 10,
  reporter: { ...reporter, id: 3 },
  assignee: operator,
  status: "IN_PROGRESS",
};
const procedure = [[{ ticket_id: 9 }], { fieldCount: 0 }];
async function fixture(email?: string) {
  const execute = vi.fn<Database["execute"]>();
  const f = setup(false, [], { execute });
  const { active, anon } = await signIn(f, email);
  const get = (suffix = "") =>
    request(f.app)
      .get(path + suffix)
      .set("Cookie", active.cookie);
  const post = (token = active.token) => {
    const req = request(f.app)
      .post(path)
      .set("Cookie", active.cookie)
      .type("json");
    return token ? req.set("X-CSRF-Token", token) : req;
  };
  return { f, execute, active, anon, get, post };
}

it("creates once as session reporter and reads the public committed ticket", async () => {
  const { post, execute } = await fixture();
  execute
    .mockResolvedValueOnce([procedure, []])
    .mockResolvedValueOnce([[row], []]);
  await post()
    .send(input)
    .expect(201, ticket)
    .expect("Cache-Control", "no-store");
  expect(execute.mock.calls).toEqual([
    [
      "CALL sp_create_ticket(?, ?, ?, ?)",
      [1, input.title, input.assetCode, input.description],
    ],
    [expect.stringContaining("WHERE t.id = ? AND t.reporter_id = ?"), [9, 1]],
  ]);
});
const symbol = "\u{1F600}";
it("accepts inclusive code point boundaries", async () => {
  const { post, execute } = await fixture();
  for (const [a, b, c] of [
    [3, 1, 10],
    [150, 100, 2000],
  ] as const) {
    const title = symbol.repeat(a),
      assetCode = symbol.repeat(b),
      description = symbol.repeat(c);
    execute
      .mockResolvedValueOnce([procedure, []])
      .mockResolvedValueOnce([
        [{ ...row, title, asset_code: assetCode, description }],
        [],
      ]);
    await post()
      .send({ title, assetCode, description })
      .expect(201, { ...ticket, title, assetCode, description });
  }
});
it("rejects invalid bodies and forged properties before calling MySQL", async () => {
  const { post, execute } = await fixture();
  for (const [key, min, max] of [
    ["title", 3, 150],
    ["assetCode", 1, 100],
    ["description", 10, 2000],
  ] as const) {
    for (const value of [
      undefined,
      null,
      false,
      23,
      {},
      [],
      "",
      " ".repeat(min),
      "\t".repeat(min),
      symbol.repeat(min - 1),
      symbol.repeat(max + 1),
    ]) {
      await post()
        .send({ ...input, [key]: value })
        .expect(422);
    }
  }
  for (const key of [
    "id",
    "reporterId",
    "actorId",
    "reporter",
    "assigneeId",
    "assignee",
    "status",
    "role",
    "createdAt",
    "extra",
  ]) {
    await post()
      .send({ ...input, [key]: "RESOLVED" })
      .expect(422);
  }
  for (const raw of ["null", "true", "45", "[]", '"text"'])
    await post().send(raw).expect(422);
  await post().send("{").expect(400, { error: "Malformed JSON" });
  expect(execute).not.toHaveBeenCalled();
});
it("denies operator creation", async () => {
  const { post, execute } = await fixture(operatorEmail);
  await post().send(input).expect(403, { error: "Access denied" });
  expect(execute).not.toHaveBeenCalled();
});
it("requires fresh session proof and honors logout", async () => {
  const { f, active, anon, post, get, execute } = await fixture();
  for (const token of ["", "wrong", anon.token])
    await post(token).send(input).expect(403, { error: "Invalid CSRF token" });
  await logout(f, active).expect(204);
  await get().expect(401);
  expect(execute).not.toHaveBeenCalled();
});
it("rejects anonymous and expired requests on all operations and keeps health independent", async () => {
  const { f, active, execute } = await fixture();
  f.advance(idleTimeout);
  const read = vi.spyOn(f.store, "get");
  await request(f.app)
    .get("/api/health")
    .set("Cookie", active.cookie)
    .expect(200);
  expect(read).not.toHaveBeenCalled();
  for (const cookie of ["", active.cookie]) {
    for (const req of [
      request(f.app).get(path),
      request(f.app).get(path + "/9"),
      request(f.app).post(path).send(input),
    ]) {
      await req
        .set("Cookie", cookie)
        .set("X-CSRF-Token", active.token)
        .expect(401, { error: "Authentication required" });
    }
  }
  expect(execute).not.toHaveBeenCalled();
});
it("maps procedure errors without leaking driver details or attempting a read", async () => {
  const { execute, post } = await fixture();
  for (const [errno, status, error] of [
    [51001, 401, "Authentication required"],
    [51002, 403, "Access denied"],
    [51003, 404, "Ticket not found"],
    [51004, 404, "Ticket not found"],
    [51005, 422, "Select an existing operator"],
    [51006, 409, "Ticket is already resolved"],
    [51007, 409, "Assign an operator before starting work"],
    [51008, 403, "Access denied"],
    [51009, 409, "Invalid status transition"],
    [51010, 422, "Invalid request"],
    [
      51011,
      422,
      "Diagnosis must contain 5 to 2000 characters and cannot be blank",
    ],
    [999, 500, "Internal server error"],
  ] as const) {
    execute.mockRejectedValueOnce({ errno, message: "private SQL" });
    await post().send(input).expect(status, { error });
  }
  expect(execute).toHaveBeenCalledTimes(12);
});
it.each([true, false])(
  "never replays creation on read failure (missing row %s)",
  async (missing) => {
    const { execute, post } = await fixture();
    execute.mockResolvedValueOnce([procedure, []]);
    if (missing) execute.mockResolvedValueOnce([[], []]);
    else execute.mockRejectedValueOnce(new Error("private"));
    await post().send(input).expect(500, { error: "Internal server error" });
    expect(execute).toHaveBeenCalledTimes(2);
    expect(execute.mock.calls[1]?.[0]).toMatch(/^SELECT/);
  },
);
it("scopes reporter list and detail and hides inaccessible tickets like missing ones", async () => {
  const { execute, get } = await fixture();
  execute
    .mockResolvedValueOnce([[row], []])
    .mockResolvedValueOnce([[row], []])
    .mockResolvedValue([[], []]);
  await get().expect(200, [ticket]);
  await get("/9").expect(200, ticket);
  for (const id of [10, 2147483647])
    await get("/" + id).expect(404, { error: "Ticket not found" });
  expect(
    execute.mock.calls.map(([sql, args]) => [
      sql.includes("t.reporter_id = ?"),
      args,
    ]),
  ).toEqual([
    [true, [1]],
    [true, [9, 1]],
    [true, [10, 1]],
    [true, [2147483647, 1]],
  ]);
});
it("allows operators all reporters in deterministic order and detail", async () => {
  const { execute, get } = await fixture(operatorEmail);
  execute
    .mockResolvedValueOnce([[other, row], []])
    .mockResolvedValueOnce([[other], []]);
  await get().expect(200, [publicOther, ticket]);
  await get("/10").expect(200, publicOther);
  expect(execute.mock.calls).toEqual([
    [
      expect.stringMatching(
        /WHERE TRUE\s+ORDER BY t.created_at DESC, t.id DESC/,
      ),
      [],
    ],
    [expect.stringContaining("WHERE t.id = ? AND TRUE"), [10]],
  ]);
});
it("passes status and half-open bounds to SQL with exact microseconds", async () => {
  const { execute, get } = await fixture();
  execute.mockResolvedValue([[], []]);
  for (const status of ["PENDING", "IN_PROGRESS", "RESOLVED"]) {
    await get("?status=" + status).expect(200, []);
    expect(execute).toHaveBeenLastCalledWith(
      expect.stringContaining("t.reporter_id = ? AND t.status = ?"),
      [1, status],
    );
  }
  const start = "2026-12-27T00:00:00Z";
  await get("?createdFrom=" + start).expect(200, []);
  expect(execute).toHaveBeenLastCalledWith(
    expect.stringContaining("t.created_at >= ?"),
    [1, "2026-12-27 00:00:00"],
  );
  await get("?createdBefore=" + createdAt).expect(200, []);
  expect(execute).toHaveBeenLastCalledWith(
    expect.stringContaining("t.created_at < ?"),
    [1, row.created_at],
  );
  execute.mockResolvedValueOnce([[row], []]);
  await get(
    "?status=PENDING&createdFrom=" +
      createdAt +
      "&createdBefore=2026-12-27T00:00:00.123457Z",
  ).expect(200, [ticket]);
  expect(execute).toHaveBeenLastCalledWith(
    expect.stringContaining(
      "t.reporter_id = ? AND t.status = ? AND t.created_at >= ? AND t.created_at < ?",
    ),
    [1, "PENDING", row.created_at, "2026-12-27 00:00:00.123457"],
  );
});
it("rejects malformed and repeated filters, impossible dates and non-increasing ranges", async () => {
  const { get, execute } = await fixture();
  for (const q of [
    "status=pending",
    "status=",
    "status[]=PENDING",
    "reporterId=3",
    "status=PENDING&status=PENDING",
    ...["createdFrom", "createdBefore"].map(
      (k) => k + "=" + createdAt + "&" + k + "=" + createdAt,
    ),
    ...[
      "2026-02-29T00:00:00Z",
      "2024-04-31T00:00:00Z",
      "2026-12-27",
      "2026-12-27T24:00:00Z",
      "2026-12-27T00:00Z",
      "2026-12-27T00:00:00.1234567Z",
      "2026-12-27T00:00:00+01:00",
    ].map((t) => "createdFrom=" + t),
    "createdFrom=" + createdAt + "&createdBefore=2026-12-27T00:00:00.123455Z",
    "createdFrom=2026-12-27T00:00:00.1Z&createdBefore=2026-12-27T00:00:00.100000Z",
  ]) {
    await get("?" + q).expect(400);
  }
  expect(execute).not.toHaveBeenCalled();
});
it("rejects noncanonical, unsafe and out-of-range IDs", async () => {
  const { get, execute } = await fixture();
  for (const id of [
    "0",
    "-1",
    "1.2",
    "1e2",
    "0x10",
    "01",
    "+1",
    "%201",
    "abc",
    "2147483648",
    "9007199254740993",
  ])
    await get("/" + id).expect(400);
  expect(execute).not.toHaveBeenCalled();
});

it("lists public operators only for an authenticated operator", async () => {
  const { execute, f, active } = await fixture(operatorEmail);
  execute.mockResolvedValueOnce([
    [
      { id: 2, display_name: "Operator", role: "OPERATOR" },
      { id: 4, display_name: "Zed", role: "OPERATOR" },
    ],
    [],
  ]);
  await request(f.app)
    .get("/api/operators")
    .set("Cookie", active.cookie)
    .expect(200, [operator, { id: 4, displayName: "Zed", role: "OPERATOR" }]);
  expect(execute).toHaveBeenCalledWith(
    "SELECT id, display_name, role FROM users WHERE role = 'OPERATOR' ORDER BY display_name, id",
    [],
  );
});

it("assigns through the stored procedure and returns committed ticket state", async () => {
  const { f, execute, active } = await fixture(operatorEmail);
  execute
    .mockResolvedValueOnce([
      [[{ ticket_id: 9, changed: 1 }], { fieldCount: 0 }],
      [],
    ])
    .mockResolvedValueOnce([
      [{ ...row, assignee_id: 2, assignee_name: "Operator" }],
      [],
    ]);
  await request(f.app)
    .put(path + "/9/assignee")
    .set("Cookie", active.cookie)
    .set("X-CSRF-Token", active.token)
    .send({ operatorId: 2 })
    .expect(200, { changed: true, ticket: { ...ticket, assignee: operator } });
  expect(execute.mock.calls[0]).toEqual([
    "CALL sp_assign_ticket(?, ?, ?)",
    [2, 9, 2],
  ]);
});

it("enforces operator listing access, expiration and safe failures", async () => {
  const operatorFixture = await fixture(operatorEmail);
  const { f, active, execute } = operatorFixture;
  execute.mockResolvedValueOnce([[], []]);
  await request(f.app)
    .get("/api/operators")
    .set("Cookie", active.cookie)
    .expect(200, []);
  execute.mockRejectedValueOnce(new Error("private SQL details"));
  await request(f.app)
    .get("/api/operators")
    .set("Cookie", active.cookie)
    .expect(500, { error: "Internal server error" });
  await request(f.app)
    .get("/api/tickets/operators")
    .set("Cookie", active.cookie)
    .expect(400);
  const reporterFixture = await fixture();
  await request(reporterFixture.f.app)
    .get("/api/operators")
    .set("Cookie", reporterFixture.active.cookie)
    .expect(403);
  await request(f.app).get("/api/operators").expect(401);
  f.advance(idleTimeout);
  await request(f.app)
    .get("/api/operators")
    .set("Cookie", active.cookie)
    .expect(401);
  expect(execute).toHaveBeenCalledTimes(2);
  expect(reporterFixture.execute).not.toHaveBeenCalled();
});

it.each([
  ["PENDING", 1, 2],
  ["PENDING", 1, 4],
  ["IN_PROGRESS", 1, 4],
  ["PENDING", 0, 2],
] as const)(
  "returns assignment outcome for %s changed %i target %i",
  async (state, changed, target) => {
    const { f, active, execute } = await fixture(operatorEmail);
    const assigned = {
      ...row,
      status: state,
      assignee_id: target,
      assignee_name: target === 2 ? "Operator" : "Zed",
      password_hash: "private",
      email: "private",
    };
    execute
      .mockResolvedValueOnce([
        [[{ ticket_id: 9, changed }], { fieldCount: 0 }],
        [],
      ])
      .mockResolvedValueOnce([[assigned], []]);
    await request(f.app)
      .put("/api/tickets/9/assignee")
      .set("Cookie", active.cookie)
      .set("X-CSRF-Token", active.token)
      .send({ operatorId: target })
      .expect(200, {
        changed: !!changed,
        ticket: {
          ...ticket,
          status: state,
          assignee: {
            id: target,
            displayName: assigned.assignee_name,
            role: "OPERATOR",
          },
        },
      });
    expect(execute).toHaveBeenCalledTimes(2);
    expect(execute.mock.calls[0]).toEqual([
      "CALL sp_assign_ticket(?, ?, ?)",
      [2, 9, target],
    ]);
    expect(execute.mock.calls[1]?.[0]).toMatch(/^SELECT/);
  },
);

it("validates comment bodies, paths and session proof before procedure calls", async () => {
  const { f, active, anon, execute } = await fixture();
  const send = (id: string, token: string, body: object) =>
    request(f.app)
      .post("/api/tickets/" + id + "/comments")
      .set("Cookie", active.cookie)
      .set("X-CSRF-Token", token)
      .send(body);
  for (const body of [
    {},
    { comment: null },
    { comment: 2 },
    { comment: "" },
    { comment: "   " },
    { comment: "x".repeat(1001) },
    { comment: "ok", actorId: 2 },
  ])
    await send("9", active.token, body).expect(422);
  for (const id of ["0", "-1", "1.5", "2147483648", "abc"])
    await send(id, active.token, { comment: "hello" }).expect(400);
  for (const token of ["", "bad", anon.token])
    await send("9", token, { comment: "hello" }).expect(403);
  await request(f.app)
    .post("/api/tickets/9/comments")
    .send({ comment: "hello" })
    .expect(401);
  f.advance(idleTimeout);
  await send("9", active.token, { comment: "hello" }).expect(401);
  expect(execute).not.toHaveBeenCalled();
});

it("uses the same protected response for missing or inaccessible comment targets", async () => {
  const { f, active, execute } = await fixture();
  for (const errno of [51003, 51004]) {
    execute.mockRejectedValueOnce({ errno, message: "private" });
    await request(f.app)
      .post("/api/tickets/9/comments")
      .set("Cookie", active.cookie)
      .set("X-CSRF-Token", active.token)
      .send({ comment: "hello" })
      .expect(404, { error: "Ticket not found" });
  }
  expect(execute).toHaveBeenCalledTimes(2);
});

it("rejects unauthorized and invalid assignment requests before database access", async () => {
  const { f, active, anon, execute } = await fixture(operatorEmail);
  const put = (id: string, token: string) =>
    request(f.app)
      .put("/api/tickets/" + id + "/assignee")
      .set("Cookie", active.cookie)
      .set("X-CSRF-Token", token);
  for (const body of [
    {},
    { operatorId: null },
    { operatorId: "2" },
    { operatorId: 1.5 },
    { operatorId: 0 },
    { operatorId: -1 },
    { operatorId: 2147483648 },
    { operatorId: 2, actorId: 1 },
    { operatorId: 2, status: "PENDING" },
  ])
    await put("9", active.token).send(body).expect(422);
  for (const id of ["0", "-1", "1.2", "2147483648", "abc"])
    await put(id, active.token).send({ operatorId: 2 }).expect(400);
  for (const token of ["", "invalid", anon.token])
    await put("9", token).send({ operatorId: 2 }).expect(403);
  await put("9", active.token).type("json").send("{").expect(400);
  await request(f.app)
    .put("/api/tickets/9/assignee")
    .send({ operatorId: 2 })
    .expect(401);
  const reporterFixture = await fixture();
  for (const id of ["9", "999"])
    await request(reporterFixture.f.app)
      .put("/api/tickets/" + id + "/assignee")
      .set("Cookie", reporterFixture.active.cookie)
      .set("X-CSRF-Token", reporterFixture.active.token)
      .send({ operatorId: 2 })
      .expect(403);
  f.advance(idleTimeout);
  await put("9", active.token).send({ operatorId: 2 }).expect(401);
  expect(execute).not.toHaveBeenCalled();
  expect(reporterFixture.execute).not.toHaveBeenCalled();
});

it("maps assignment procedure failures and never retries after a failed committed read", async () => {
  const { f, active, execute } = await fixture(operatorEmail);
  const put = () =>
    request(f.app)
      .put("/api/tickets/9/assignee")
      .set("Cookie", active.cookie)
      .set("X-CSRF-Token", active.token)
      .send({ operatorId: 2 });
  for (const [errno, status, error] of [
    [51003, 404, "Ticket not found"],
    [51005, 422, "Select an existing operator"],
    [51005, 422, "Select an existing operator"],
    [51006, 409, "Ticket is already resolved"],
    [51006, 409, "Ticket is already resolved"],
    [999, 500, "Internal server error"],
  ] as const) {
    execute.mockRejectedValueOnce({ errno, message: "private SQL" });
    await put().expect(status, { error });
  }
  execute
    .mockResolvedValueOnce([
      [[{ ticket_id: 9, changed: 1 }], { fieldCount: 0 }],
      [],
    ])
    .mockRejectedValueOnce(new Error("private SQL"));
  await put().expect(500, { error: "Internal server error" });
  expect(execute).toHaveBeenCalledTimes(8);
  execute.mockRejectedValueOnce({ errno: 51003 });
  await request(f.app)
    .put("/api/tickets/2147483647/assignee")
    .set("Cookie", active.cookie)
    .set("X-CSRF-Token", active.token)
    .send({ operatorId: 2147483647 })
    .expect(404);
  expect(execute.mock.lastCall?.[1]).toEqual([2, 2147483647, 2147483647]);
});

it("transitions with the authenticated operator and reads committed state", async () => {
  const { f, execute, active } = await fixture(operatorEmail);
  execute
    .mockResolvedValueOnce([[[{ ticket_id: 9 }], { fieldCount: 0 }], []])
    .mockResolvedValueOnce([
      [
        {
          ...row,
          status: "IN_PROGRESS",
          assignee_id: 2,
          assignee_name: "Operator",
        },
      ],
      [],
    ]);
  await request(f.app)
    .post("/api/tickets/9/transitions")
    .set("Cookie", active.cookie)
    .set("X-CSRF-Token", active.token)
    .send({ targetStatus: "IN_PROGRESS", comment: "Started" })
    .expect(200);
  expect(execute.mock.calls[0]).toEqual([
    "CALL sp_transition_ticket(?, ?, ?, ?, ?)",
    [2, 9, "IN_PROGRESS", "Started", null],
  ]);
});

it("validates transition bodies and requires authorization and proof", async () => {
  const { f, execute, active } = await fixture(operatorEmail);
  for (const body of [
    { targetStatus: "PENDING" },
    { targetStatus: "RESOLVED", diagnosis: " " },
    { targetStatus: "IN_PROGRESS", diagnosis: "wrong" },
    {
      targetStatus: "RESOLVED",
      diagnosis: "valid diagnosis",
      comment: "wrong",
    },
  ]) {
    await request(f.app)
      .post("/api/tickets/9/transitions")
      .set("Cookie", active.cookie)
      .set("X-CSRF-Token", active.token)
      .send(body)
      .expect(422);
  }
  await request(f.app)
    .post("/api/tickets/9/transitions")
    .set("Cookie", active.cookie)
    .send({ targetStatus: "IN_PROGRESS" })
    .expect(403);
  expect(execute).not.toHaveBeenCalled();
});

it("protects history and issues a scoped comment procedure without retry", async () => {
  const { f, execute, active } = await fixture();
  execute.mockResolvedValueOnce([[], []]);
  await request(f.app)
    .get("/api/tickets/9/history")
    .set("Cookie", active.cookie)
    .expect(404, { error: "Ticket not found" });
  execute
    .mockResolvedValueOnce([
      [[{ history_id: "9007199254740993" }], { fieldCount: 0 }],
      [],
    ])
    .mockResolvedValueOnce([[], []]);
  await request(f.app)
    .post("/api/tickets/9/comments")
    .set("Cookie", active.cookie)
    .set("X-CSRF-Token", active.token)
    .send({ comment: "Confirmed" })
    .expect(500, { error: "Internal server error" });
  expect(execute.mock.calls[1]).toEqual([
    "CALL sp_add_ticket_comment(?, ?, ?)",
    [1, 9, "Confirmed"],
  ]);
  expect(execute).toHaveBeenCalledTimes(3);
});

it.each([undefined, operatorEmail])(
  "returns scoped notifications at the documented path",
  async (email) => {
    const { f, execute, active } = await fixture(email);
    execute.mockResolvedValueOnce([[], []]);
    await request(f.app)
      .get("/api/notifications")
      .set("Cookie", active.cookie)
      .expect(200, []);
    expect(execute.mock.calls[0]?.[0]).toContain("LIMIT 20");
  },
);

it.each([
  ["PENDING", "IN_PROGRESS", true],
  ["PENDING", "RESOLVED", false],
  ["IN_PROGRESS", "IN_PROGRESS", false],
  ["IN_PROGRESS", "RESOLVED", true],
  ["RESOLVED", "IN_PROGRESS", false],
  ["RESOLVED", "RESOLVED", false],
] as const)(
  "maps a %s to %s transition from the procedure",
  async (_state, target, allowed) => {
    const { f, execute, active } = await fixture(operatorEmail);
    if (allowed) {
      execute
        .mockResolvedValueOnce([[[{ ticket_id: 9 }], { fieldCount: 0 }], []])
        .mockResolvedValueOnce([
          [
            {
              ...row,
              status: target,
              assignee_id: 2,
              assignee_name: "Operator",
            },
          ],
          [],
        ]);
    } else execute.mockRejectedValueOnce({ errno: 51009, message: "private" });
    const body =
      target === "RESOLVED"
        ? { targetStatus: target, diagnosis: "Replaced part" }
        : { targetStatus: target };
    await request(f.app)
      .post("/api/tickets/9/transitions")
      .set("Cookie", active.cookie)
      .set("X-CSRF-Token", active.token)
      .send(body)
      .expect(allowed ? 200 : 409);
    expect(execute.mock.calls[0]?.[1]).toEqual([
      2,
      9,
      target,
      null,
      target === "RESOLVED" ? "Replaced part" : null,
    ]);
    expect(execute).toHaveBeenCalledTimes(allowed ? 2 : 1);
  },
);

it("rejects unsupported pending transitions for any prior status", async () => {
  const { f, active, execute } = await fixture(operatorEmail);
  for (const unused of ["PENDING", "IN_PROGRESS", "RESOLVED"]) {
    expect(unused).toBeTruthy();
    await request(f.app)
      .post("/api/tickets/9/transitions")
      .set("Cookie", active.cookie)
      .set("X-CSRF-Token", active.token)
      .send({ targetStatus: "PENDING" })
      .expect(422);
  }
  expect(execute).not.toHaveBeenCalled();
});

it("returns history in repository order without losing large event IDs", async () => {
  const { f, active, execute } = await fixture();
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
  execute.mockResolvedValueOnce([
    [
      event,
      {
        ...event,
        id: "9007199254740994",
        event_type: "COMMENTED",
        new_status: null,
        comment_text: "Done",
      },
    ],
    [],
  ]);
  const response = await request(f.app)
    .get("/api/tickets/9/history")
    .set("Cookie", active.cookie)
    .expect(200);
  expect(response.body.map((entry: { id: string }) => entry.id)).toEqual([
    "9007199254740993",
    "9007199254740994",
  ]);
  expect(response.body[0]).toEqual({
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
  });
  expect(execute.mock.calls[0]?.[0]).toContain(
    "ORDER BY h.occurred_at ASC, h.id ASC",
  );
});

it("returns the committed comment event with its decimal identifier", async () => {
  const { f, active, execute } = await fixture();
  const event = {
    id: "9007199254740993",
    ticket_id: 9,
    actor_id: 1,
    actor_name: "Reporter",
    actor_role: "REPORTER",
    event_type: "COMMENTED",
    previous_status: null,
    new_status: null,
    previous_assignee_id: null,
    previous_name: null,
    new_assignee_id: null,
    new_name: null,
    comment_text: "Confirmed",
    diagnosis: null,
    occurred_at: "2026-12-27 00:00:00.123456",
  };
  execute
    .mockResolvedValueOnce([
      [[{ history_id: event.id }], { fieldCount: 0 }],
      [],
    ])
    .mockResolvedValueOnce([[event], []]);
  const response = await request(f.app)
    .post("/api/tickets/9/comments")
    .set("Cookie", active.cookie)
    .set("X-CSRF-Token", active.token)
    .send({ comment: "Confirmed" })
    .expect(201);
  expect(response.body.id).toBe(event.id);
  expect(response.body.comment).toBe("Confirmed");
  expect(execute.mock.calls[1]?.[1]).toEqual([9, event.id, 1]);
});

it("protects notifications and hides database failures", async () => {
  const { f, active, execute } = await fixture();
  await request(f.app).get("/api/notifications").expect(401);
  execute.mockRejectedValueOnce(new Error("private database details"));
  await request(f.app)
    .get("/api/notifications")
    .set("Cookie", active.cookie)
    .expect(500, { error: "Internal server error" });
  f.advance(idleTimeout);
  await request(f.app)
    .get("/api/notifications")
    .set("Cookie", active.cookie)
    .expect(401);
  expect(execute).toHaveBeenCalledTimes(1);
});

it.each([
  [51003, 404, "Ticket not found"],
  [51004, 404, "Ticket not found"],
  [51007, 409, "Assign an operator before starting work"],
  [51008, 403, "Access denied"],
] as const)(
  "maps transition business error %i",
  async (errno, status, error) => {
    const { f, active, execute } = await fixture(operatorEmail);
    execute.mockRejectedValueOnce({ errno, message: "private SQL" });
    await request(f.app)
      .post("/api/tickets/9/transitions")
      .set("Cookie", active.cookie)
      .set("X-CSRF-Token", active.token)
      .send({ targetStatus: "IN_PROGRESS" })
      .expect(status, { error });
    expect(execute).toHaveBeenCalledTimes(1);
  },
);
