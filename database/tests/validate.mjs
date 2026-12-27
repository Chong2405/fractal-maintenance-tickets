// Run locally after backend npm ci. Pipe the password from a masked prompt,
// never a command argument. Each run leaves a fresh schema with empty tables.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const mysql = createRequire(new URL("../../backend/package.json", import.meta.url))("mysql2/promise");
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const schema = "fractal_probe_" + randomUUID().replaceAll("-", "");
const tables = ["users", "tickets", "ticket_history"];
const files = ["001_users.sql", "002_tickets.sql", "003_ticket_history.sql"];
const cases = read("./001_schema_validation.sql").trim().split(/\r?\n\r?\n/).slice(1);
const definitions = files.map((file) => read("../schema/" + file));

async function verifyMetadata(db) {
  const [columns] = await db.query(`
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = DATABASE() ORDER BY table_name, ordinal_position`);
  const expected = {
    users: "id display_name email password_hash role created_at",
    tickets: "id reporter_id assignee_id title asset_code description status created_at",
    ticket_history: "id ticket_id actor_id event_type previous_status new_status previous_assignee_id new_assignee_id comment_text diagnosis occurred_at",
  };
  for (const table of tables) {
    assert.deepEqual(columns.filter(row => row[0] === table).map(row => row[1]), expected[table].split(" "));
  }
  const [engines] = await db.query(`
    SELECT engine, table_collation FROM information_schema.tables WHERE table_schema = DATABASE()`);
  assert.deepEqual(engines, tables.map(() => ["InnoDB", "utf8mb4_0900_ai_ci"]));

  const [keys] = await db.query(`
    SELECT CONCAT(k.table_name, '.', k.column_name, ' -> ', k.referenced_table_name, '.', k.referenced_column_name)
    FROM information_schema.key_column_usage k
    JOIN information_schema.referential_constraints r USING (constraint_schema, constraint_name, table_name)
    WHERE k.table_schema = DATABASE() AND r.delete_rule = 'RESTRICT' AND r.update_rule = 'RESTRICT'`);
  assert.deepEqual(keys.flat().sort(), [
    "tickets.reporter_id -> users.id", "tickets.assignee_id -> users.id",
    "ticket_history.ticket_id -> tickets.id", "ticket_history.actor_id -> users.id",
    "ticket_history.previous_assignee_id -> users.id", "ticket_history.new_assignee_id -> users.id",
  ].sort());

  const [indexes] = await db.query(`
    SELECT CONCAT(table_name, ':', GROUP_CONCAT(column_name ORDER BY seq_in_index))
    FROM information_schema.statistics WHERE table_schema = DATABASE()
    GROUP BY table_name, index_name`);
  assert.deepEqual(indexes.flat().sort(), [
    "users:id", "users:email", "tickets:id", "tickets:reporter_id,created_at",
    "tickets:assignee_id,created_at", "tickets:status,created_at", "tickets:created_at",
    "ticket_history:id", "ticket_history:ticket_id,occurred_at,id", "ticket_history:actor_id",
    "ticket_history:previous_assignee_id", "ticket_history:new_assignee_id",
  ].sort());
  const [checks] = await db.query(`
    SELECT constraint_name FROM information_schema.table_constraints
    WHERE table_schema = DATABASE() AND constraint_type = 'CHECK' AND enforced = 'YES'`);
  assert.equal(checks.length, 12);
  console.log("Verified 3 tables, 25 columns, 6 restrictive FKs, 12 indexes and 12 enforced checks.");
}

async function exercise(db) {
  let passed = 0;
  let rejected = 0;
  await db.beginTransaction();
  try {
    for (const block of cases) {
      const [, expected, label, sql] = block.match(/^-- (ok|\d+) (.+)\r?\n([^;]+);$/) ?? [];
      assert.ok(sql, "Invalid test case format");
      let actual = "ok";
      try {
        await db.query(sql);
      } catch (error) {
        if (!error.errno) throw error;
        actual = String(error.errno);
      }
      if (actual !== expected) {
        console.error("FAIL", label, "expected", expected, "got", actual);
        continue;
      }
      passed++;
      if (actual !== "ok") rejected++;
    }
    console.log(passed + "/" + cases.length + " cases passed, including " + rejected + " expected errors.");
    assert.equal(passed, cases.length);
    const [defaults] = await db.query(`
      SELECT status, assignee_id, ABS(TIMESTAMPDIFF(SECOND, created_at, UTC_TIMESTAMP(6))) < 60
      FROM tickets WHERE id = 2`);
    assert.deepEqual(defaults, [["PENDING", null, 1]]);
    const [events] = await db.query(`
      SELECT event_type, actor_id FROM ticket_history WHERE ticket_id = 1 ORDER BY occurred_at, id`);
    assert.deepEqual(events, [
      ["CREATED", 1], ["ASSIGNED", 2], ["STATUS_CHANGED", 2], ["REASSIGNED", 2],
      ["STATUS_CHANGED", 3], ["COMMENTED", 1], ["COMMENTED", 3],
    ]);
    console.log("Verified unassigned pending default, UTC timestamp and history order.");
  } finally {
    await db.rollback();
    for (const table of tables) {
      const [counts] = await db.query("SELECT COUNT(*) FROM ??", [table]);
      assert.equal(counts[0][0], 0);
    }
    console.log("Rollback verified. All three tables are empty.");
  }
}

async function main() {
  assert.ok(!process.stdin.isTTY, "Use a masked local password prompt");
  const password = readFileSync(0, "utf8").replace(/\r?\n$/, "");
  assert.ok(password, "No local password supplied");
  const db = await mysql.createConnection({
    host: "127.0.0.1", port: 3307, user: "root", password, rowsAsArray: true,
    // Local MySQL uses its generated, self-signed certificate on loopback.
    ssl: { rejectUnauthorized: false },
  });
  try {
    const [[identity]] = await db.query("SELECT VERSION(), @@version_comment, @@port, DATABASE()");
    assert.deepEqual(identity, ["8.4.13", "MySQL Community Server - GPL", 3307, null]);
    console.log("Verified", ...identity.slice(0, 3));
    await db.query("SET SESSION sql_mode = 'STRICT_ALL_TABLES,ONLY_FULL_GROUP_BY,NO_ENGINE_SUBSTITUTION'");
    await db.query("SET SESSION time_zone = '+03:00'");
    await db.query("CREATE DATABASE ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci", [schema]);
    console.log("Created", schema);
    await db.query("USE ??", [schema]);
    for (const definition of definitions) await db.query(definition);
    await verifyMetadata(db);
    await exercise(db);
  } finally {
    await db.end();
  }
}

main().catch(error => {
  // Avoid logging connection details, SQL text or credentials.
  console.error("Validation failed", error.code ?? error.name, error.errno ?? "", error.stack?.split("\n").find(line => line.includes("at ") && line.includes("validate.mjs"))?.trim());
  process.exitCode = 1;
});
