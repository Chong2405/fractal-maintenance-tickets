// Opt-in from backend/ in PowerShell 7, separate from the credential-free Vitest suite:
// Read-Host 'Local MySQL root password' -MaskInput | node tests/mysql.integration.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createConnection, createPool, type Pool } from "mysql2/promise";
import { poolSettings } from "../src/config/database.ts";
import { DatabaseError } from "../src/repositories/database.ts";
import { historyRepository } from "../src/repositories/history.ts";
import { ticketProcedures } from "../src/repositories/procedures.ts";
import { ticketRepository } from "../src/repositories/tickets.ts";
import { userRepository } from "../src/repositories/users.ts";

const schema = "fractal_repo_" + randomUUID().replaceAll("-", "");
const read = (path: string) =>
  readFileSync(new URL("../../database/" + path, import.meta.url), "utf8");
let stage = "server identity";

async function run(pool: Pool) {
  const users = userRepository(pool);
  const tickets = ticketRepository(pool);
  const writes = ticketProcedures(pool);
  const history = historyRepository(pool);
  stage = "user projections";
  const owner = await users.findById(1);
  const other = await users.findById(2);
  const first = await users.findById(3);
  const second = await users.findById(4);
  assert.ok(owner && other && first && second);
  assert.deepEqual(Object.keys(owner).sort(), ["displayName", "id", "role"]);
  assert.deepEqual(await users.findForAuthentication("owner@example.invalid"), {
    user: owner,
    passwordHash: "invalid-hash",
  });
  assert.deepEqual(await users.listOperators(), [first, second]);
  assert.equal(
    await users.findForAuthentication("unknown@example.invalid"),
    null,
  );

  stage = "creation and ticket visibility";
  const input = {
    title: "Pump 🔧",
    assetCode: "P-7",
    description: "Pump isn't starting",
  };
  const { ticketId: id } = await writes.create(owner.id, input);
  const ticket = await tickets.findById(owner, id);
  assert.ok(ticket);
  assert.deepEqual(ticket, {
    ...input,
    id,
    assignee: null,
    status: "PENDING",
    reporter: owner,
    createdAt: ticket.createdAt,
  });
  assert.match(ticket.createdAt, /\.\d{6}Z$/);
  assert.equal(await tickets.findById(other, id), null);
  assert.deepEqual(await tickets.findById(first, id), ticket);
  assert.deepEqual(await tickets.list(other), []);
  assert.deepEqual(
    await tickets.list(owner, {
      createdFrom: ticket.createdAt,
      status: "PENDING",
    }),
    [ticket],
  );
  assert.deepEqual(
    await tickets.list(owner, { createdBefore: ticket.createdAt }),
    [],
  );
  assert.deepEqual(await tickets.list(owner, { status: "RESOLVED" }), []);

  stage = "writes and protected errors";
  await assert.rejects(writes.assign(owner.id, id, 3), {
    code: "FORBIDDEN_ROLE",
    httpStatus: 403,
  });
  await assert.rejects(writes.addComment(other.id, id, "Hidden"), {
    code: "TICKET_INACCESSIBLE",
    httpStatus: 404,
  });
  await assert.rejects(writes.addComment(owner.id, 99999, "Missing"), {
    code: "TICKET_NOT_FOUND",
    httpStatus: 404,
  });
  assert.deepEqual(await writes.assign(4, id, 3), {
    ticketId: id,
    changed: true,
  });
  assert.deepEqual(await writes.assign(3, id, 3), {
    ticketId: id,
    changed: false,
  });
  assert.deepEqual(
    await writes.transition(3, id, {
      targetStatus: "IN_PROGRESS",
      comment: "Starting",
    }),
    { ticketId: id },
  );
  await writes.assign(3, id, 4);
  await assert.rejects(
    writes.transition(3, id, { targetStatus: "RESOLVED", diagnosis: "Fixed" }),
    { code: "NOT_CURRENT_ASSIGNEE" },
  );
  await writes.transition(4, id, {
    targetStatus: "RESOLVED",
    diagnosis: "Fixed",
  });
  assert.deepEqual(await tickets.findById(owner, id), {
    ...ticket,
    status: "RESOLVED",
    assignee: second,
  });

  stage = "lossless BIGINT and event retrieval";
  const { historyId } = await writes.addComment(1, id, "Confirmed");
  assert.equal(historyId, "9007199254740998");
  const next = await writes.addComment(3, id, "Follow-up");
  assert.equal(next.historyId, "9007199254740999");
  const events = await history.list(owner, id);
  assert.ok(events);
  assert.deepEqual(
    events.map((e) => e.eventType),
    [
      "CREATED",
      "ASSIGNED",
      "STATUS_CHANGED",
      "REASSIGNED",
      "STATUS_CHANGED",
      "COMMENTED",
      "COMMENTED",
    ],
  );
  assert.deepEqual(events[3]?.previousAssignee, first);
  assert.deepEqual(events[3]?.newAssignee, second);
  assert.equal(events[2]?.comment, "Starting");
  assert.equal(events[4]?.diagnosis, "Fixed");
  assert.equal(events[0]?.id, "9007199254740993");
  assert.deepEqual(await history.findById(first, id, historyId), events[5]);
  assert.deepEqual(
    await history.findById(first, id, next.historyId),
    events[6],
  );
  assert.equal(await history.findById(other, id, historyId), null);
  assert.equal(await history.list(other, id), null);
  assert.deepEqual(await history.list(second, id), events);
  console.log(
    "User projection, four CALLs, reads, protected failures, microseconds and large IDs passed.",
  );

  stage = "historical notification recipients";
  assert.deepEqual(await history.notifications(owner), [events[4], events[2]]);
  assert.deepEqual(await history.notifications(other), []);
  assert.deepEqual(await history.notifications(first), [events[1]]);
  assert.deepEqual(await history.notifications(second), [events[3]]);
  const eligible: number[] = [];
  for (let i = 0; i < 21; i++) {
    const { ticketId } = await writes.create(2, input);
    await writes.assign(4, ticketId, 3);
    await writes.transition(3, ticketId, { targetStatus: "IN_PROGRESS" });
    eligible.unshift(ticketId);
  }
  const self = await writes.create(1, input);
  await writes.assign(3, self.ticketId, 3);
  // Newer ineligible rows must never displace an eligible event.
  for (let i = 0; i < 21; i++)
    await writes.addComment(3, self.ticketId, "Note " + i);
  assert.deepEqual(
    (await history.notifications(first)).map((e) => e.ticketId),
    eligible.slice(0, 20),
  );
  assert.deepEqual(
    (await history.notifications(other)).map((e) => e.ticketId),
    eligible.slice(0, 20),
  );
  assert.deepEqual(
    (await tickets.list(first)).map((t) => t.id),
    [self.ticketId, ...eligible, id],
  );
  assert.deepEqual(
    (
      await tickets.list(other, {
        createdFrom: ticket.createdAt,
        status: "IN_PROGRESS",
      })
    ).map((t) => t.id),
    eligible,
  );
  assert.deepEqual(
    (await tickets.list(owner)).map((t) => t.id),
    [self.ticketId, id],
  );
  console.log(
    "Both notification audiences, historical assignment, self-exclusion, limit 20 and ordering passed.",
  );
}

async function main() {
  assert.ok(!process.stdin.isTTY, "Use a masked prompt");
  const password = readFileSync(0, "utf8").replace(/\r?\n$/, "");
  assert.ok(password);
  // Only this isolated local harness uses the installer account and self-signed certificate.
  const local = {
    ...poolSettings,
    host: "127.0.0.1",
    port: 3307,
    user: "root",
    password,
    ssl: { rejectUnauthorized: false },
  };
  const setup = await createConnection({
    host: local.host,
    port: local.port,
    user: local.user,
    password,
    ssl: local.ssl,
  });
  try {
    const [rows] = await setup.query(
      "SELECT VERSION() AS version, @@version_comment AS product, @@port AS port, DATABASE() AS db",
    );
    assert.deepEqual(rows, [
      {
        version: "8.4.13",
        product: "MySQL Community Server - GPL",
        port: 3307,
        db: null,
      },
    ]);
    stage = "isolated schema";
    await setup.query(
      "CREATE DATABASE ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci",
      [schema],
    );
    console.log("MySQL 8.4.13, 3307. Created", schema);
    await setup.query("USE ??", [schema]);
    await setup.query(
      "SET SESSION sql_mode = 'STRICT_ALL_TABLES,ONLY_FULL_GROUP_BY,NO_ENGINE_SUBSTITUTION'",
    );
    for (const file of ["001_users", "002_tickets", "003_ticket_history"])
      await setup.query(read("schema/" + file + ".sql"));
    for (const file of [
      "001_create_ticket",
      "002_assign_ticket",
      "003_transition_ticket",
      "004_add_ticket_comment",
    ]) {
      const sql = read("procedures/" + file + ".sql")
        .split("DELIMITER $$")[1]
        ?.split("$$")[0];
      assert.ok(sql);
      await setup.query(sql);
    }
    await setup.query(read("tests/002_procedure_validation.sql"));
    await setup.query(
      "ALTER TABLE ticket_history AUTO_INCREMENT = 9007199254740993",
    );
  } finally {
    await setup.end();
  }
  // A single slot also exercises connection reuse after rejected writes.
  const pool = createPool({ ...local, database: schema, connectionLimit: 1 });
  const deadline = setTimeout(() => {
    console.error("Integration timeout", stage);
    process.exit(1);
  }, 60000);
  try {
    await run(pool);
  } finally {
    await pool.end();
    clearTimeout(deadline);
  }
  console.log("Integration checks passed. Test pool closed.");
}
main().catch((error: unknown) => {
  console.error(
    "Integration failed:",
    stage,
    error instanceof DatabaseError
      ? error.code
      : error instanceof Error
        ? error.name
        : "unknown",
  );
  process.exitCode = 1;
});
