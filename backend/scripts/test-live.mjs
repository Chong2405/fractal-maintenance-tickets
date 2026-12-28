import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setDefaultResultOrder } from "node:dns";
import { createServer } from "node:http";
import process from "node:process";
import console from "node:console";
import { Buffer } from "node:buffer";
import { createConnection, createPool } from "mysql2/promise";
import { argon2id, hash } from "argon2";
import request from "supertest";

const caPath = process.env.FRACTAL_LOCAL_CA;
if (process.platform !== "win32" || !caPath || process.stdin.isTTY)
  throw new Error("Windows, FRACTAL_LOCAL_CA and masked stdin are required");
const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const password = Buffer.concat(chunks)
  .toString("utf8")
  .replace(/\r?\n$/, "");
if (!password) throw new Error("Administrator input is required");
const ca = await readFile(caPath);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const suffix = randomBytes(8).toString("hex");
const schema = "fractal_l2_test_" + suffix;
const account = "fr_test_" + suffix;
const runtimePassword = randomBytes(32).toString("hex");
const fixturePassword = randomBytes(20).toString("hex");
const sessionSecret = randomBytes(32).toString("hex");
const options = {
  host: "localhost",
  port: 3307,
  ssl: { ca, rejectUnauthorized: true, verifyIdentity: true },
  multipleStatements: false,
};
setDefaultResultOrder("ipv4first");
let admin, pool, sessions, server, serverUuid;
let schemaCreated = false,
  accountCreated = false;
let stage = "connection";
try {
  admin = await createConnection({ ...options, user: "root", password });
  const [identity] = await admin.query(
    "SELECT @@port AS port, VERSION() AS version, @@version_comment AS product, @@server_uuid AS uuid, @@sql_mode AS mode",
  );
  assert.equal(identity[0].port, 3307);
  assert.match(identity[0].version, /^8\.4\./);
  assert.match(identity[0].product, /MySQL/i);
  assert.match(identity[0].mode, /STRICT/);
  serverUuid = identity[0].uuid;
  const [existingSchemas] = await admin.query(
    "SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?",
    [schema],
  );
  const [existingAccounts] = await admin.query(
    "SELECT User FROM mysql.user WHERE User = ? AND Host = '127.0.0.1'",
    [account],
  );
  assert.equal(existingSchemas.length + existingAccounts.length, 0);
  stage = "test schema setup";
  await admin.query(
    `CREATE DATABASE \`${schema}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`,
  );
  schemaCreated = true;
  await admin.query(`USE \`${schema}\``);
  for (const file of [
    "001_users.sql",
    "002_tickets.sql",
    "003_ticket_history.sql",
    "004_sessions.sql",
  ]) {
    await admin.query(
      await readFile(join(root, "database", "schema", file), "utf8"),
    );
  }
  for (const file of [
    "001_create_ticket.sql",
    "002_assign_ticket.sql",
    "003_transition_ticket.sql",
    "004_add_ticket_comment.sql",
  ]) {
    const sql = await readFile(
      join(root, "database", "procedures", file),
      "utf8",
    );
    await admin.query(
      sql.replace(/^DELIMITER .*$/gm, "").replace(/END\$\$/, "END"),
    );
  }
  const encoded = await hash(fixturePassword, { type: argon2id });
  await admin.execute(
    "INSERT INTO users (display_name,email,password_hash,role) VALUES (?, ?, ?, ?)",
    ["Reporter", "reporter@example.test", encoded, "REPORTER"],
  );
  await admin.execute(
    "INSERT INTO users (display_name,email,password_hash,role) VALUES (?, ?, ?, ?)",
    ["Operator", "operator@example.test", encoded, "OPERATOR"],
  );
  await admin.query("CREATE USER ?@'127.0.0.1' IDENTIFIED BY ?", [
    account,
    runtimePassword,
  ]);
  accountCreated = true;
  for (const table of ["users", "tickets", "ticket_history"])
    await admin.query(
      `GRANT SELECT ON \`${schema}\`.\`${table}\` TO ?@'127.0.0.1'`,
      [account],
    );
  await admin.query(
    `GRANT SELECT, INSERT, UPDATE, DELETE ON \`${schema}\`.sessions TO ?@'127.0.0.1'`,
    [account],
  );
  for (const proc of [
    "sp_create_ticket",
    "sp_assign_ticket",
    "sp_transition_ticket",
    "sp_add_ticket_comment",
  ])
    await admin.query(
      `GRANT EXECUTE ON PROCEDURE \`${schema}\`.\`${proc}\` TO ?@'127.0.0.1'`,
      [account],
    );
  stage = "restricted TLS pool";
  const { poolSettings } = await import("../src/config/database.ts");
  const { createSessionStore, sessionMiddleware } =
    await import("../src/config/session.ts");
  const { userRepository } = await import("../src/repositories/users.ts");
  const { createApp } = await import("../src/app.ts");
  pool = createPool({
    ...poolSettings,
    ...options,
    database: schema,
    user: account,
    password: runtimePassword,
  });
  const [who] = await pool.query("SELECT CURRENT_USER() AS account");
  assert.equal(who[0].account, account + "@127.0.0.1");
  const [tls] = await pool.query("SHOW SESSION STATUS LIKE 'Ssl_cipher'");
  assert.ok(tls[0]?.Value);
  sessions = await createSessionStore(pool);
  let clock = Date.now();
  const app = createApp({
    ticketDatabase: pool,
    session: sessionMiddleware(sessions.store, sessionSecret, false),
    dependencies: {
      users: userRepository(pool),
      renew: sessions.renew,
      now: () => clock,
    },
    production: false,
  });
  server = createServer(app);
  await new Promise((ok, fail) =>
    server.once("error", fail).listen(0, "127.0.0.1", ok),
  );
  stage = "session and workflow";
  async function signIn(email) {
    const agent = request.agent(server);
    const anon = await agent.get("/api/auth/csrf").expect(200);
    await agent
      .post("/api/auth/login")
      .set("X-CSRF-Token", anon.body.csrfToken)
      .send({ email, password: fixturePassword })
      .expect(200);
    await agent.get("/api/auth/me").expect(200);
    const proof = await agent.get("/api/auth/csrf").expect(200);
    return { agent, token: proof.body.csrfToken, stale: anon.body.csrfToken };
  }
  const reporter = await signIn("reporter@example.test");
  await reporter.agent
    .post("/api/tickets")
    .set("X-CSRF-Token", reporter.stale)
    .send({
      title: "Fixture incident",
      assetCode: "DEV-001",
      description: "A synthetic equipment incident.",
    })
    .expect(403);
  const created = await reporter.agent
    .post("/api/tickets")
    .set("X-CSRF-Token", reporter.token)
    .send({
      title: "Fixture incident",
      assetCode: "DEV-001",
      description: "A synthetic equipment incident.",
    })
    .expect(201);
  const id = created.body.id;
  assert.equal(created.body.status, "PENDING");
  assert.equal(created.body.assignee, null);
  const operator = await signIn("operator@example.test");
  await operator.agent
    .post("/api/auth/login")
    .set("X-CSRF-Token", operator.token)
    .send({ email: "operator@example.test", password: fixturePassword })
    .expect(409);
  await operator.agent
    .put(`/api/tickets/${id}/assignee`)
    .set("X-CSRF-Token", operator.token)
    .send({ operatorId: 2 })
    .expect(200);
  await operator.agent
    .post(`/api/tickets/${id}/transitions`)
    .set("X-CSRF-Token", operator.token)
    .send({ targetStatus: "IN_PROGRESS" })
    .expect(200);
  await operator.agent
    .post(`/api/tickets/${id}/transitions`)
    .set("X-CSRF-Token", operator.token)
    .send({
      targetStatus: "RESOLVED",
      diagnosis: "Replaced the synthetic part",
    })
    .expect(200);
  const history = await reporter.agent
    .get(`/api/tickets/${id}/history`)
    .expect(200);
  assert.deepEqual(
    history.body.map((event) => event.eventType),
    ["CREATED", "ASSIGNED", "STATUS_CHANGED", "STATUS_CHANGED"],
  );
  const bell = await reporter.agent.get("/api/notifications").expect(200);
  assert.equal(bell.body.filter((event) => event.ticketId === id).length, 2);
  const ownBell = await operator.agent.get("/api/notifications").expect(200);
  assert.equal(ownBell.body.length, 0);
  stage = "concurrent transitions";
  const race = await reporter.agent
    .post("/api/tickets")
    .set("X-CSRF-Token", reporter.token)
    .send({
      title: "Concurrent fixture",
      assetCode: "DEV-002",
      description: "A synthetic concurrency test.",
    })
    .expect(201);
  const raceId = race.body.id;
  await operator.agent
    .put(`/api/tickets/${raceId}/assignee`)
    .set("X-CSRF-Token", operator.token)
    .send({ operatorId: 2 })
    .expect(200);
  const attempt = () =>
    operator.agent
      .post(`/api/tickets/${raceId}/transitions`)
      .set("X-CSRF-Token", operator.token)
      .send({ targetStatus: "IN_PROGRESS" });
  const results = await Promise.all([attempt(), attempt()]);
  assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
  const raceHistory = await reporter.agent
    .get(`/api/tickets/${raceId}/history`)
    .expect(200);
  assert.equal(
    raceHistory.body.filter((event) => event.eventType === "STATUS_CHANGED")
      .length,
    1,
  );
  stage = "history failure rollback";
  const rollback = await reporter.agent
    .post("/api/tickets")
    .set("X-CSRF-Token", reporter.token)
    .send({
      title: "Rollback fixture",
      assetCode: "DEV-003",
      description: "A synthetic rollback test.",
    })
    .expect(201);
  const rollbackId = rollback.body.id;
  await operator.agent
    .put(`/api/tickets/${rollbackId}/assignee`)
    .set("X-CSRF-Token", operator.token)
    .send({ operatorId: 2 })
    .expect(200);
  await admin.query(
    "CREATE TRIGGER fail_test_history BEFORE INSERT ON ticket_history FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'synthetic history failure'",
  );
  await operator.agent
    .post(`/api/tickets/${rollbackId}/transitions`)
    .set("X-CSRF-Token", operator.token)
    .send({ targetStatus: "IN_PROGRESS" })
    .expect(500);
  await admin.query("DROP TRIGGER fail_test_history");
  const rolledBack = await reporter.agent
    .get(`/api/tickets/${rollbackId}`)
    .expect(200);
  assert.equal(rolledBack.body.status, "PENDING");
  const rollbackHistory = await reporter.agent
    .get(`/api/tickets/${rollbackId}/history`)
    .expect(200);
  assert.equal(rollbackHistory.body.length, 2);
  await reporter.agent
    .post("/api/auth/logout")
    .set("X-CSRF-Token", reporter.token)
    .expect(204);
  await reporter.agent.get("/api/auth/me").expect(401);
  stage = "session deadlines";
  const minute = 60000;
  const idle = await signIn("reporter@example.test");
  clock += 29 * minute;
  await idle.agent.get("/api/auth/me").expect(200);
  clock += 29 * minute;
  await idle.agent.get("/api/auth/me").expect(200);
  clock += 30 * minute;
  await idle.agent.get("/api/auth/me").expect(401);
  // Start a new fixture aligned with the adapter clock before advancing time.
  clock = Date.now();
  const absolute = await signIn("operator@example.test");
  for (let i = 0; i < 23; i++) {
    clock += 20 * minute;
    await absolute.agent.get("/api/auth/me").expect(200);
  }
  clock += 20 * minute - 1;
  await absolute.agent.get("/api/auth/me").expect(200);
  clock += 1;
  await absolute.agent.get("/api/auth/me").expect(401);
  console.log(
    "Restricted TLS, real sessions and the four-event workflow passed.",
  );
} catch (error) {
  const code = /^[A-Z_0-9]+$/.test(error?.code ?? "")
    ? error.code
    : "CHECK_FAILED";
  const http = /^expected (\d{3}).*got (\d{3})/.exec(error?.message ?? "");
  console.error(code, http ? "expected " + http[1] + " got " + http[2] : "");
  console.error(
    `Live integration failed during ${stage}; no secrets or driver errors were printed.`,
  );
  process.exitCode = 1;
} finally {
  try {
    if (server) await new Promise((resolveClose) => server.close(resolveClose));
  } catch {
    process.exitCode = 1;
  }
  try {
    await sessions?.close();
  } catch {
    process.exitCode = 1;
  }
  try {
    await pool?.end();
  } catch {
    process.exitCode = 1;
  }
  if (admin && (schemaCreated || accountCreated)) {
    try {
      const [check] = await admin.query(
        "SELECT @@port AS port, @@server_uuid AS uuid",
      );
      assert.equal(check[0].port, 3307);
      assert.equal(check[0].uuid, serverUuid);
      assert.match(schema, /^fractal_l2_test_[0-9a-f]{16}$/);
      assert.match(account, /^fr_test_[0-9a-f]{16}$/);
      if (accountCreated)
        await admin.query("DROP USER ?@'127.0.0.1'", [account]);
      if (schemaCreated) await admin.query(`DROP DATABASE \`${schema}\``);
      console.log("Disposable test resources removed.");
    } catch {
      console.error(
        `Cleanup could not be verified for schema ${schema} and account ${account}.`,
      );
      process.exitCode = 1;
    }
  }
  await admin?.end();
}
