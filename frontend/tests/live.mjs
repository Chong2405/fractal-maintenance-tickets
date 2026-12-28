/* global console, document, window, URL, fetch */
// Opt in with node tests/live.mjs after both builds and local setup.
// Each new run retains one incident per device and one handoff. Reuse the
// printed run label to resume an interrupted check without duplicating rows.
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { createRequire } from "node:module";
import process from "node:process";
import { randomBytes } from "node:crypto";
import { chromium } from "@playwright/test";
import { preview, createServer } from "vite";

const backend = new URL("../../backend/", import.meta.url);
const env = parseEnv(readFileSync(new URL(".env", backend), "utf8"));
assert.ok(
  env.NODE_ENV === "development" &&
    env.DB_HOST === "localhost" &&
    env.DB_PORT === "3307" &&
    env.PORT === "3000" &&
    /^fractal_l2_dev_[a-f0-9]{10}$/.test(env.DB_NAME),
);
const mysql = createRequire(new URL("package.json", backend))("mysql2/promise");
const label = process.argv[2] ?? randomBytes(4).toString("hex");
assert.match(label, /^[a-f0-9]{8}$/);
console.log("Live run", label);
let child,
  browser,
  vite,
  db,
  step = "startup";
function stop() {
  if (child?.pid && child.exitCode === null)
    execFileSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], {
      stdio: "ignore",
    });
  child = undefined;
}
async function start() {
  child = spawn("cmd.exe", ["/d", "/c", "npm run start:local"], {
    cwd: backend,
    windowsHide: true,
    stdio: ["ignore", "pipe", "ignore"],
  });
  let ready = false;
  child.stdout.on("data", (chunk) => {
    if (chunk.toString().includes("API listening on port 3000")) ready = true;
  });
  for (let i = 0; i < 100 && !ready && child.exitCode === null; i++)
    await delay(100);
  assert.ok(ready);
}
async function workflow(width, compiled = false) {
  const context = await browser.newContext({
    viewport: { width, height: 850 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const origin = "http://127.0.0.1:" + (compiled ? 4173 : 5173);
  const button = (name) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  const fill = (name, value) =>
    page.getByLabel(name, { exact: true }).fill(value);
  const visible = (text) =>
    page.getByText(text, { exact: true }).first().waitFor();
  const fit = async () =>
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
  async function api(
    path,
    expected = 200,
    data,
    method = data ? "POST" : "GET",
  ) {
    const headers = {};
    if (data) headers["X-CSRF-Token"] = (await api("/demo/session")).csrfToken;
    const r = await context.request.fetch(origin + "/api" + path, {
      method,
      data,
      headers,
      maxRedirects: 0,
    });
    assert.equal(r.status(), expected, path);
    if (expected === 200 || expected === 201) return r.json();
  }
  async function choose(name) {
    step = width + " choose " + name;
    if (await button("Close").isVisible()) await button("Close").click();
    const selector = page.getByLabel("Viewing as");
    if ((await selector.inputValue()) !== name) {
      const old = (await context.cookies()).find((c) => c.name === "sid");
      assert.ok(old?.httpOnly);
      await Promise.all([
        page.waitForEvent("load"),
        selector.selectOption(name),
      ]);
      await selector.waitFor();
      const r = await fetch(origin + "/api/tickets", {
        headers: { cookie: "sid=" + old.value },
      });
      assert.equal(r.status, 401);
    }
    await button("All statuses").waitFor();
    await fit();
    return (await api("/demo/session")).user;
  }
  step = width + " load";
  assert.deepEqual(await api("/health"), { status: "ok" });
  await page.goto(origin);
  const alex = await choose("alex");
  if (compiled || ![1440, 390].includes(width)) {
    await page.reload();
    await button("All statuses").waitFor();
    await button("All statuses").click();
    await page.locator("[name=status]").selectOption("RESOLVED");
    const title = "Synthetic sensor " + label + " 1440";
    const ticket = (await api("/tickets")).find((t) => t.title === title);
    assert.equal(ticket.status, "RESOLVED");
    const day = new Date(ticket.createdAt).toLocaleDateString("sv-SE");
    await fill("From", day);
    await fill("Through", day);
    await button("Apply filters").click();
    await button(new RegExp(title)).click();
    await visible("Confirmed sensor recovery");
    await fit();

    console.log(
      width,
      compiled ? "preview" : "dev",
      "reload, filters and details passed",
    );
    await context.close();
    return;
  }
  const title = "Synthetic sensor " + label + " " + width;
  const card = button(new RegExp(title));
  step = width + " create";
  let ticket = (await api("/tickets")).find((t) => t.title === title);
  if (!ticket) {
    if (width < 1100) await button("New ticket").click();
    await fill("Title", title);
    await fill("Equipment or asset code", "QA-" + width);
    await fill(
      "Description",
      "Synthetic sensor reports inconsistent readings.",
    );
    await button("Create ticket").click();
    await card.waitFor();
    ticket = (await api("/tickets")).find((t) => t.title === title);
    assert.equal(ticket.status, "PENDING");
    assert.equal(ticket.assignee, null);
  }
  const path = "/tickets/" + ticket.id;
  const history = () => api(path + "/history");
  const initial = await history();
  console.log(width, "ticket", ticket.id, "events", initial.length);
  assert.equal(initial[0].eventType, "CREATED");
  if (!ticket.assignee) assert.equal(initial.length, 1);
  step = "restart and reload";
  if (width === 1440) {
    stop();
    await start();
  }
  assert.deepEqual((await api("/demo/session")).user, alex);
  assert.deepEqual(await api(path), ticket);
  assert.deepEqual(await history(), initial);
  await page.reload();
  await button("All statuses").waitFor();
  if (!ticket.assignee) await card.waitFor();
  let handoff;
  if (width === 1440) {
    const name = "Synthetic handoff " + label;
    handoff =
      (await api("/tickets")).find((t) => t.title === name) ??
      (await api("/tickets", 201, {
        title: name,
        assetCode: "QA-H",
        description: "Synthetic operator handoff check.",
      }));
  }

  await choose("casey");
  step = "reporter privacy";
  assert.ok(!(await api("/tickets")).some((t) => t.id === ticket.id));
  assert.equal(await card.count(), 0);
  await api(path, 404);
  await api(path + "/history", 404);
  await api(path + "/comments", 404, { comment: "Unauthorized" });

  const jordan = await choose("jordan");
  step = "assignment";
  if (handoff) {
    const morgan = (await api("/operators")).find(
      (u) => u.displayName === "Morgan Lee",
    );
    const hp = "/tickets/" + handoff.id;
    if (!handoff.assignee)
      await api(hp + "/assignee", 200, { operatorId: jordan.id }, "PUT");
    await api(hp + "/assignee", 200, { operatorId: morgan.id }, "PUT");
    await api(hp + "/transitions", 403, { targetStatus: "IN_PROGRESS" });
    assert.deepEqual(
      (await api(hp + "/history")).map((e) => e.eventType),
      ["CREATED", "ASSIGNED", "REASSIGNED"],
    );
  }
  const diagnosis = "Replaced synthetic sensor " + width;
  if (ticket.status !== "RESOLVED") {
    if (width < 760 && ticket.status === "IN_PROGRESS")
      await button("In Progress").click();
    await card.click();
    if (ticket.status === "PENDING") {
      if (!ticket.assignee) await button("Assign to me").click();
      await button("Start Work").waitFor();
      const before = await history();
      assert.equal(before.length, 2);
      await button("Assign to me").click();
      await visible("Already assigned to this operator.");
      await api(path + "/transitions", 409, {
        targetStatus: "RESOLVED",
        diagnosis,
      });
      assert.deepEqual(await history(), before);
      assert.equal((await api(path)).status, "PENDING");
      step = "start";
      await button("Start Work").click();
      await fill("Optional start note", "Checking sensor");
      await button("Confirm start").click();
    }
    step = "resolve";
    await fill("Diagnosis", "bad");
    assert.ok(await button("Resolve Ticket").isDisabled());
    await api(path + "/transitions", 422, {
      targetStatus: "RESOLVED",
      diagnosis: " ",
    });
    assert.equal((await history()).length, 3);
    step = "valid diagnosis";
    await page.getByLabel(/Diagnosis/).fill(diagnosis);
    // The draft contains the same text as the saved history entry.
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().endsWith("/transitions") && response.status() === 200,
      ),
      button("Resolve Ticket").click(),
    ]);
    await page.getByLabel("Diagnosis", { exact: true }).waitFor({
      state: "detached",
    });
    await page.getByText(diagnosis).first().waitFor();
    await fit();
    assert.equal((await history()).length, 4);
  }
  const four = (await history()).slice(0, 4);
  assert.deepEqual(
    four.map((e) => e.eventType),
    ["CREATED", "ASSIGNED", "STATUS_CHANGED", "STATUS_CHANGED"],
  );
  assert.deepEqual(
    four.map((e) => e.actor.id),
    [alex.id, jordan.id, jordan.id, jordan.id],
  );
  assert.equal(four[2].comment, "Checking sensor");
  assert.equal(four[3].diagnosis, diagnosis);

  if (handoff) {
    await choose("morgan");
    assert.equal(
      (await api("/tickets/" + handoff.id)).assignee.displayName,
      "Morgan Lee",
    );
    assert.ok(
      (await api("/notifications")).some((e) => e.ticketId === handoff.id),
    );
  }
  await choose("alex");
  step = "notifications";
  assert.equal(
    (await api("/notifications")).filter((e) => e.ticketId === ticket.id)
      .length,
    2,
  );
  async function openBell() {
    await button(/Notifications/).click();
    const index = (await api("/notifications"))
      .filter((e) => e.eventType === "STATUS_CHANGED")
      .findIndex((e) => e.ticketId === ticket.id);
    await button(/STATUS CHANGED/)
      .nth(index)
      .click();
    await page.getByText(diagnosis).first().waitFor();
  }
  await openBell();
  step = "comment";
  const comment = "Confirmed sensor recovery";
  if ((await history()).length === 4) {
    await fill("Comment", comment);
    await button("Add comment").click();
    await visible(comment);
  }
  await page.reload();
  await openBell();
  await visible(comment);
  const five = await history();
  assert.equal(five.length, 5);
  assert.deepEqual(five.slice(0, 4), four);
  assert.equal(five[4].actor.id, alex.id);
  step = "persisted rows";
  const [rows] = await db.execute(
    "SELECT CAST(id AS CHAR) id, actor_id,event_type,new_status,comment_text,diagnosis FROM ticket_history WHERE ticket_id=? ORDER BY occurred_at,id",
    [ticket.id],
  );
  assert.deepEqual(
    rows,
    five.map((e) => ({
      id: e.id,
      actor_id: e.actor.id,
      event_type: e.eventType,
      new_status: e.newStatus,
      comment_text: e.comment,
      diagnosis: e.diagnosis,
    })),
  );
  const [stored] = await db.execute(
    "SELECT status,assignee_id FROM tickets WHERE id=?",
    [ticket.id],
  );
  assert.deepEqual(stored, [{ status: "RESOLVED", assignee_id: jordan.id }]);

  await context.close();
  console.log(width, "lifecycle and SQL comparison passed");
}
try {
  db = await mysql.createConnection({
    host: env.DB_HOST,
    port: 3307,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    ssl: {
      ca: readFileSync(env.NODE_EXTRA_CA_CERTS),
      rejectUnauthorized: true,
      verifyIdentity: true,
    },
  });
  await start();
  browser = await chromium.launch({ channel: "msedge" });
  vite = await createServer({
    server: { host: "127.0.0.1", port: 5173, strictPort: true },
  });
  await vite.listen();
  for (const width of [1440, 1280, 768, 390, 360]) await workflow(width);
  await vite.close();
  vite = await preview({
    preview: { host: "127.0.0.1", port: 4173, strictPort: true },
  });
  await workflow(1280, true);
} catch (error) {
  console.error(
    "Failed at",
    step,
    error.name,
    error.stack?.match(/live\.mjs:\d+/)?.[0],
    typeof error.actual === "number" ? error.actual : "",
  );
  process.exitCode = 1;
} finally {
  stop();
  await browser?.close();
  await vite?.close();
  await db?.end();
}
