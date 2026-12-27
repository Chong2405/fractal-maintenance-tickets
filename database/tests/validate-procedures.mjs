// From the repository root in PowerShell 7:
// Read-Host 'Local MySQL root password' -MaskInput | node database/tests/validate-procedures.mjs
// No schema name is accepted from the caller. Each run retains its own synthetic data.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";

const mysql = createRequire(
  new URL("../../backend/package.json", import.meta.url),
)("mysql2/promise");
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const schema = "fractal_procedures_" + randomUUID().replaceAll("-", "");
const tables = ["001_users", "002_tickets", "003_ticket_history"];
const routines = [
  "001_create_ticket",
  "002_assign_ticket",
  "003_transition_ticket",
  "004_add_ticket_comment",
];
const errors = {
  ACTOR_NOT_FOUND: 51001,
  FORBIDDEN_ROLE: 51002,
  TICKET_NOT_FOUND: 51003,
  TICKET_INACCESSIBLE: 51004,
  INVALID_OPERATOR: 51005,
  TICKET_RESOLVED: 51006,
  TICKET_UNASSIGNED: 51007,
  NOT_CURRENT_ASSIGNEE: 51008,
  INVALID_TRANSITION: 51009,
  INVALID_INPUT: 51010,
  INVALID_DIAGNOSIS: 51011,
  TEST_HISTORY_FAILURE: 51999,
};
const connections = [];
let stage = "connect";
let rejected = 0;

async function connect(password) {
  const db = await mysql.createConnection({
    host: "127.0.0.1",
    port: 3307,
    user: "root",
    password,
    ssl: { rejectUnauthorized: false }, // Local self-signed MySQL certificate only.
    charset: "UTF8MB4_GENERAL_CI",
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
    connectTimeout: 5000,
  });
  connections.push(db);
  const [identity] = await db.query(
    "SELECT VERSION() AS version, @@version_comment AS product, CAST(@@port AS CHAR) AS port, DATABASE() AS db",
  );
  assert.deepEqual(identity, [
    {
      version: "8.4.13",
      product: "MySQL Community Server - GPL",
      port: "3307",
      db: null,
    },
  ]);
  await db.query(
    "SET SESSION sql_mode = 'STRICT_ALL_TABLES,ONLY_FULL_GROUP_BY,NO_ENGINE_SUBSTITUTION'",
  );
  await db.query(
    "SET SESSION innodb_lock_wait_timeout = 8, lock_wait_timeout = 8, time_zone = '+03:00'",
  );
  return db;
}

async function install(db) {
  await db.query(
    "CREATE DATABASE ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci",
    [schema],
  );
  console.log("MySQL Community Server 8.4.13 on 3307. New schema", schema);
  for (const connection of connections)
    await connection.query("USE ??", [schema]);
  for (const table of tables)
    await db.query(read("../schema/" + table + ".sql"));
  for (const file of routines) {
    stage = file;
    // DELIMITER is a mysql client command. mysql2 accepts one entire CREATE statement.
    const sql = read("../procedures/" + file + ".sql")
      .split("DELIMITER $$")[1]
      .split("$$")[0];
    await db.query(sql);
  }
  const [installed] =
    await db.query(`SELECT routine_name AS name FROM information_schema.routines
    WHERE routine_schema = DATABASE() AND routine_type = 'PROCEDURE'
      AND FIND_IN_SET('STRICT_ALL_TABLES', sql_mode)`);
  assert.deepEqual(
    installed.map((row) => row.name).sort(),
    routines.map((file) => "sp_" + file.slice(4)).sort(),
  );
  console.log("All four routines installed in strict mode.");
  stage = "synthetic fixtures";
  await db.query(read("./002_procedure_validation.sql"));
  await db.query(
    "ALTER TABLE ticket_history AUTO_INCREMENT = 9007199254740993",
  );
}

const create = (
  actor = 1,
  title = "Fan",
  asset = "A",
  description = "Broken fan",
) => ["sp_create_ticket", actor, title, asset, description];
const assign = (ticket, target = 3, actor = 3) => [
  "sp_assign_ticket",
  actor,
  ticket,
  target,
];
const transition = (
  ticket,
  target,
  comment = null,
  diagnosis = null,
  actor = 3,
) => ["sp_transition_ticket", actor, ticket, target, comment, diagnosis];
const start = (ticket, actor = 3, comment = null) =>
  transition(ticket, "IN_PROGRESS", comment, null, actor);
const resolve = (ticket, actor = 3, diagnosis = "Fixed") =>
  transition(ticket, "RESOLVED", null, diagnosis, actor);
const comment = (ticket, actor, text) => [
  "sp_add_ticket_comment",
  actor,
  ticket,
  text,
];

async function call(db, [name, ...args]) {
  const [result] = await db.execute(
    {
      sql: "CALL " + name + "(" + args.map(() => "?").join(",") + ")",
      timeout: 12000,
    },
    args,
  );
  assert.equal(result[0].length, 1);
  return result[0][0];
}

async function ticket(db, id) {
  const [[row]] = await db.query("SELECT * FROM tickets WHERE id = ?", [id]);
  return row;
}
async function history(db, id) {
  const [rows] = await db.query(
    "SELECT * FROM ticket_history WHERE ticket_id = ? ORDER BY occurred_at, id",
    [id],
  );
  return rows;
}
async function snapshot(db) {
  // Compare full rows, including timestamps and payloads, across the entire small fixture.
  const [tickets] = await db.query("SELECT * FROM tickets ORDER BY id");
  const [events] = await db.query("SELECT * FROM ticket_history ORDER BY id");
  return { tickets, events };
}

async function reject(db, reader, op, expected) {
  const before = await snapshot(reader);
  await assert.rejects(call(db, op), {
    sqlState: "45000",
    errno: errors[expected],
    sqlMessage: expected,
  });
  assert.deepEqual(await snapshot(reader), before);
  assert.deepEqual(await snapshot(db), before);
  // MySQL's SERVER_STATUS_IN_TRANS must be clear after the handler.
  const [ping] = await db.query("DO 1");
  assert.equal(ping.serverStatus & 1, 0);
  rejected++;
}

async function workflow(db, reader) {
  const { ticket_id: id } = await call(db, create());
  const initial = await ticket(reader, id);
  assert.deepEqual(
    [initial.reporter_id, initial.assignee_id, initial.status],
    [1, null, "PENDING"],
  );
  const [[utc]] = await reader.query(
    "SELECT ABS(TIMESTAMPDIFF(SECOND, created_at, UTC_TIMESTAMP(6))) < 60 AS ok FROM tickets WHERE id=?",
    [id],
  );
  assert.equal(Number(utc.ok), 1);
  assert.deepEqual(await call(db, assign(id, 3, 4)), {
    ticket_id: id,
    changed: 1,
  });
  const before = await snapshot(reader);
  assert.deepEqual(await call(db, assign(id)), { ticket_id: id, changed: 0 });
  assert.deepEqual(await snapshot(reader), before);
  assert.deepEqual(await call(db, start(id)), { ticket_id: id });
  assert.deepEqual(await call(db, resolve(id)), { ticket_id: id });
  assert.deepEqual(await ticket(reader, id), {
    ...initial,
    status: "RESOLVED",
    assignee_id: 3,
  });
  const events = await history(reader, id);
  assert.deepEqual(
    events.map((e) => [
      e.event_type,
      e.actor_id,
      e.previous_status,
      e.new_status,
      e.previous_assignee_id,
      e.new_assignee_id,
      e.comment_text,
      e.diagnosis,
    ]),
    [
      ["CREATED", 1, null, "PENDING", null, null, null, null],
      ["ASSIGNED", 4, null, null, null, 3, null, null],
      ["STATUS_CHANGED", 3, "PENDING", "IN_PROGRESS", null, null, null, null],
      [
        "STATUS_CHANGED",
        3,
        "IN_PROGRESS",
        "RESOLVED",
        null,
        null,
        null,
        "Fixed",
      ],
    ],
  );
  assert.equal(events[0].id, "9007199254740993");
  assert.match(events[0].occurred_at, /\.\d{6}$/);
  console.log(
    "Four-event lifecycle, UTC, duplicate no-op, IDs and final assignee verified.",
  );
  return id;
}

async function checkComment(db, reader, id, actor, text) {
  const before = await ticket(reader, id);
  const count = (await history(reader, id)).length;
  const { history_id } = await call(db, comment(id, actor, text));
  assert.equal(typeof history_id, "string");
  assert.ok(BigInt(history_id) > BigInt(Number.MAX_SAFE_INTEGER));
  const events = await history(reader, id);
  const last = events.at(-1);
  assert.equal(events.length, count + 1);
  assert.deepEqual(
    [last.id, last.event_type, last.actor_id, last.comment_text],
    [history_id, "COMMENTED", actor, text],
  );
  assert.deepEqual(await ticket(reader, id), before);
}

async function permissions(db, reader, closed) {
  const deny = (op, error) => reject(db, reader, op, error);
  const { ticket_id: id } = await call(db, create());
  for (const op of [
    create(null),
    assign(id, 3, 99),
    start(id, 99),
    comment(id, 99, "Hello"),
  ])
    await deny(op, "ACTOR_NOT_FOUND");
  for (const op of [
    create(3),
    assign(id, 3, 1),
    start(id, 1),
    assign(9999, 3, 1),
    start(9999, 1),
  ])
    await deny(op, "FORBIDDEN_ROLE");
  for (const op of [assign(9999), start(9999), comment(9999, 1, "Note")])
    await deny(op, "TICKET_NOT_FOUND");
  for (const target of [1, 99, null])
    await deny(assign(id, target), "INVALID_OPERATOR");
  for (const target of [3, 4])
    await deny(assign(closed, target), "TICKET_RESOLVED");
  for (const op of [start(closed), resolve(closed)])
    await deny(op, "TICKET_RESOLVED");
  await deny(transition(closed, "PENDING"), "INVALID_INPUT");
  await deny(comment(id, 2, "Private"), "TICKET_INACCESSIBLE");
  await deny(start(id), "TICKET_UNASSIGNED");
  await checkComment(db, reader, id, 1, "Pending");
  await call(db, assign(id));
  await deny(assign(id, 3, 1), "FORBIDDEN_ROLE");
  await deny(start(id, 4), "NOT_CURRENT_ASSIGNEE");
  await deny(resolve(id), "INVALID_TRANSITION");
  await call(db, assign(id, 4));
  await deny(start(id), "NOT_CURRENT_ASSIGNEE");
  await call(db, start(id, 4, "Inspecting"));
  await deny(start(id, 4), "INVALID_TRANSITION");
  await deny(transition(id, "PENDING", null, null, 4), "INVALID_INPUT");
  await deny(resolve(id), "NOT_CURRENT_ASSIGNEE");
  await checkComment(db, reader, id, 3, "In progress");
  await call(db, assign(id, 3, 4));
  await deny(resolve(id, 4), "NOT_CURRENT_ASSIGNEE");
  const unchanged = await snapshot(reader);
  assert.equal((await call(db, assign(id))).changed, 0);
  assert.deepEqual(await snapshot(reader), unchanged);
  assert.equal((await ticket(reader, id)).status, "IN_PROGRESS");
  await call(db, resolve(id));
  const events = await history(reader, id);
  assert.deepEqual(
    events
      .filter((e) => e.event_type === "REASSIGNED")
      .map((e) => [e.actor_id, e.previous_assignee_id, e.new_assignee_id]),
    [
      [3, 3, 4],
      [4, 4, 3],
    ],
  );
  assert.deepEqual(
    events
      .filter((e) => e.event_type === "STATUS_CHANGED")
      .map((e) => [e.actor_id, e.comment_text]),
    [
      [4, "Inspecting"],
      [3, null],
    ],
  );
  await checkComment(db, reader, id, 1, "Resolved");
  await checkComment(db, reader, id, 4, "Operator follow-up");
  console.log(
    "Role, privacy, assignment transfer, comment and transition checks passed.",
  );
}

async function boundaries(db, reader) {
  const invalid = (op) => reject(db, reader, op, "INVALID_INPUT");
  const blank = " \t\n\u00a0".repeat(3);
  const glyph = "🔧";
  for (const [index, min, max] of [
    [2, 3, 150],
    [3, 1, 100],
    [4, 10, 2000],
  ]) {
    for (const value of [
      null,
      "",
      blank,
      glyph.repeat(min - 1),
      glyph.repeat(max + 1),
    ]) {
      const op = create();
      op[index] = value;
      await invalid(op);
    }
  }
  for (const [title, asset, description, commentLength, diagnosisLength] of [
    [3, 1, 10, 1, 5],
    [150, 100, 2000, 1000, 2000],
  ]) {
    const fields = [title, asset, description].map((size) =>
      glyph.repeat(size),
    );
    const { ticket_id: id } = await call(db, create(1, ...fields));
    const row = await ticket(reader, id);
    assert.deepEqual([row.title, row.asset_code, row.description], fields);
    await call(db, assign(id));
    const text = glyph.repeat(commentLength);
    const diagnosis = glyph.repeat(diagnosisLength);
    await checkComment(db, reader, id, 1, text);
    await call(db, start(id, 3, text));
    await call(db, resolve(id, 3, diagnosis));
    const events = await history(reader, id);
    assert.equal(events.at(-2).comment_text, text);
    assert.equal(events.at(-1).diagnosis, diagnosis);
  }

  const { ticket_id: id } = await call(db, create());
  await call(db, assign(id));
  for (const target of [
    null,
    "",
    "OTHER",
    "PENDING",
    "in_progress",
    "IN_PROGRESS ",
    "RESOLVEDX",
  ])
    await invalid(transition(id, target));
  await invalid(transition(id, "IN_PROGRESS", null, "Fixed"));
  await invalid(comment(id, 1, null));
  for (const value of ["", blank, glyph.repeat(1001), "x".repeat(70000)]) {
    await invalid(start(id, 3, value));
    await invalid(comment(id, 3, value));
  }
  await call(db, start(id));
  await invalid(transition(id, "RESOLVED", "Unrelated", "Fixed"));
  for (const value of [null, "", blank, glyph.repeat(4), glyph.repeat(2001)])
    await reject(db, reader, resolve(id, 3, value), "INVALID_DIAGNOSIS");
  console.log(
    "Unicode field boundaries, whitespace, NULL, enum casing and shape checks passed.",
  );
}

async function rollbackCases(db, reader) {
  // This fixture exists only in the freshly created test schema. Only this
  // connection sets the flag. Normal calls use the unmodified procedures.
  await db.query(`CREATE TRIGGER test_history_failure BEFORE INSERT ON ticket_history
    FOR EACH ROW BEGIN
      IF @fail_history = 1 THEN
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51999, MESSAGE_TEXT = 'TEST_HISTORY_FAILURE';
      END IF;
    END`);
  async function fail(op) {
    await db.query("SET @fail_history = 1");
    try {
      await reject(db, reader, op, "TEST_HISTORY_FAILURE");
    } finally {
      await db.query("SET @fail_history = NULL");
    }
  }
  await fail(create());
  const { ticket_id: id } = await call(db, create());
  await fail(assign(id));
  await call(db, assign(id));
  await fail(assign(id, 4));
  await fail(start(id));
  await call(db, start(id));
  await fail(resolve(id));
  await call(db, resolve(id));
  assert.equal((await history(reader, id)).length, 4);
  console.log(
    "5 forced history failures rolled back: create, assign, reassign, start, resolve.",
  );
}

// A third session holds the ticket until both worker sessions are waiting on
// its record lock. Observe actual InnoDB waits before releasing the barrier.
async function race(guard, first, second, id, ops) {
  const pending = [];
  await guard.beginTransaction();
  try {
    await guard.query("SELECT id FROM tickets WHERE id = ? FOR UPDATE", [id]);
    for (const [index, worker] of [first, second].entries()) {
      pending.push(
        call(worker, ops[index]).then(
          (value) => ({ value }),
          (error) => ({ error }),
        ),
      );
      const deadline = Date.now() + 2500;
      while (true) {
        const [waiting] = await guard.query(
          `
          SELECT DISTINCT t.PROCESSLIST_ID
          FROM performance_schema.data_locks l
          JOIN performance_schema.threads t ON t.THREAD_ID = l.THREAD_ID
          WHERE l.OBJECT_SCHEMA = DATABASE() AND l.OBJECT_NAME = 'tickets'
            AND l.LOCK_TYPE = 'RECORD' AND l.LOCK_STATUS = 'WAITING'
            AND t.PROCESSLIST_ID IN (?,?)`,
          [first.threadId, second.threadId],
        );
        if (waiting.length === pending.length) break;
        assert.ok(Date.now() < deadline, "Workers did not overlap");
        await delay(15);
      }
    }
  } finally {
    await guard.rollback();
    await Promise.all(pending);
  }
  return Promise.all(pending);
}

async function concurrency(guard, a, b) {
  assert.equal(new Set([guard.threadId, a.threadId, b.threadId]).size, 3);
  for (const phase of ["start", "resolve"]) {
    for (const order of ["duplicate", "assign-first", "transition-first"]) {
      stage = "race " + phase + " " + order;
      const { ticket_id: id } = await call(guard, create());
      await call(guard, assign(id));
      const resolving = phase === "resolve";
      if (resolving) await call(guard, start(id));
      const initial = await ticket(guard, id);
      const before = await history(guard, id);
      const move = resolving ? resolve(id) : start(id);
      const transfer = assign(id, 4);
      const operations =
        order === "duplicate"
          ? [move, move]
          : order === "assign-first"
            ? [transfer, move]
            : [move, transfer];
      const results = await race(guard, a, b, id, operations);
      const final = await ticket(guard, id);
      const after = await history(guard, id);
      assert.deepEqual(after.slice(0, before.length), before);
      const added = after.slice(before.length);
      const newStatus = resolving ? "RESOLVED" : "IN_PROGRESS";
      const reassigned = ["REASSIGNED", 3, 3, 4, null, null, null];
      const moved = [
        "STATUS_CHANGED",
        3,
        null,
        null,
        initial.status,
        newStatus,
        resolving ? "Fixed" : null,
      ];
      const outcomes = results.map(({ value, error }) => {
        if (error) {
          assert.equal(error.sqlState, "45000");
          assert.equal(error.errno, errors[error.sqlMessage]);
          return error.sqlMessage;
        }
        assert.equal(value.ticket_id, id);
        if ("changed" in value) assert.equal(value.changed, 1);
        return "OK";
      });
      let expected;
      if (order === "duplicate") {
        assert.deepEqual(
          outcomes.sort(),
          [resolving ? "TICKET_RESOLVED" : "INVALID_TRANSITION", "OK"].sort(),
        );
        expected = [moved];
      } else {
        // Queue order is a scheduling hint. Check whichever serialization won.
        const [assignment, transition] =
          order === "assign-first" ? outcomes : outcomes.toReversed();
        if (transition === "NOT_CURRENT_ASSIGNEE") {
          assert.equal(assignment, "OK");
          expected = [reassigned];
        } else {
          assert.equal(transition, "OK");
          assert.equal(assignment, resolving ? "TICKET_RESOLVED" : "OK");
          expected = resolving ? [moved] : [moved, reassigned];
        }
      }
      assert.deepEqual(final, {
        ...initial,
        assignee_id: expected.includes(reassigned) ? 4 : 3,
        status: expected.includes(moved) ? newStatus : initial.status,
      });
      assert.deepEqual(
        added.map((e) => [
          e.event_type,
          e.actor_id,
          e.previous_assignee_id,
          e.new_assignee_id,
          e.previous_status,
          e.new_status,
          e.diagnosis,
        ]),
        expected,
      );
      console.log(
        stage,
        "both waiting, committed",
        added.map((e) => e.event_type).join(" then "),
        outcomes.join("/"),
      );
    }
  }
}

async function main() {
  assert.ok(!process.stdin.isTTY, "Use a masked password prompt");
  const password = readFileSync(0, "utf8").replace(/\r?\n$/, "");
  assert.ok(password, "No password supplied");
  const timeout = setTimeout(() => {
    console.error("Validation timeout", stage);
    for (const db of connections) db.destroy();
    process.exitCode = 1;
  }, 60000);
  try {
    const db = await connect(password);
    const a = await connect(password);
    const b = await connect(password);
    stage = "schema installation";
    await install(db);
    stage = "workflow";
    const closed = await workflow(db, a);
    stage = "permissions";
    await permissions(db, a, closed);
    stage = "text and target boundaries";
    await boundaries(db, a);
    stage = "rollback";
    await rollbackCases(db, a);
    console.log(
      rejected,
      "rejections with unchanged data and clean connection state.",
    );
    await concurrency(db, a, b);
    console.log("Procedure validation complete.");
  } finally {
    await Promise.allSettled(connections.map((db) => db.end()));
    clearTimeout(timeout);
  }
}

main().catch((error) => {
  console.error(
    "FAILED",
    stage,
    error.code ?? error.name,
    error.errno ?? "",
    error.sqlState ?? "",
    error.stack
      ?.split("\n")
      .find(
        (line) =>
          line.includes("at ") && line.includes("validate-procedures.mjs"),
      )
      ?.trim(),
  );
  process.exitCode = 1;
});
