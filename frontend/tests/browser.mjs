/* global URL, document, window, console */
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { createServer } from "vite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";

const server = await createServer({
  server: { host: "127.0.0.1", port: 5173, strictPort: true },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({
    executablePath:
      "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    headless: true,
  });
  for (const width of [1440, 1280, 768, 390, 360]) {
    const context = await browser.newContext({
      viewport: { width, height: 800 },
    });
    const page = await context.newPage();
    const reporter = { id: 1, displayName: "Alex Reed", role: "REPORTER" };
    const operator = { id: 2, displayName: "Jordan Blake", role: "OPERATOR" };
    const nextOperator = { id: 3, displayName: "Morgan Lee", role: "OPERATOR" };
    let actor = reporter;
    let ticket;
    const history = [];
    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      const method = route.request().method();
      if (url.pathname === "/api/auth/me")
        return route.fulfill({
          status: 401,
          json: { error: "Authentication required" },
        });
      if (url.pathname === "/api/auth/csrf")
        return route.fulfill({ json: { csrfToken: "browser-fixture" } });
      if (url.pathname === "/api/auth/login") {
        const email = route.request().postDataJSON().email;
        actor = email.startsWith("jordan")
          ? operator
          : email.startsWith("morgan")
            ? nextOperator
            : reporter;
        return route.fulfill({ json: actor });
      }
      if (url.pathname === "/api/auth/logout")
        return route.fulfill({ status: 204 });
      if (url.pathname === "/api/operators")
        return route.fulfill({ json: [operator, nextOperator] });
      if (url.pathname === "/api/notifications")
        return route.fulfill({
          json:
            actor.role === "REPORTER"
              ? history
                  .filter((event) => event.eventType === "STATUS_CHANGED")
                  .map((event) => ({ ...event, ticketId: 9 }))
                  .reverse()
              : [],
        });
      if (url.pathname === "/api/tickets" && method === "POST") {
        ticket = {
          id: 9,
          ...route.request().postDataJSON(),
          status: "PENDING",
          reporter,
          assignee: null,
          createdAt: "2026-12-27T00:00:00.123456Z",
        };
        history.push({
          id: "1",
          eventType: "CREATED",
          actor: reporter,
          occurredAt: ticket.createdAt,
          comment: null,
          diagnosis: null,
        });
        return route.fulfill({ status: 201, json: ticket });
      }
      if (url.pathname === "/api/tickets")
        return route.fulfill({ json: ticket ? [ticket] : [] });
      if (url.pathname === "/api/tickets/9")
        return route.fulfill({ json: ticket });
      if (url.pathname === "/api/tickets/9/history")
        return route.fulfill({ json: history });
      if (url.pathname === "/api/tickets/9/comments") {
        const event = {
          id: String(history.length + 1),
          ticketId: 9,
          eventType: "COMMENTED",
          actor,
          occurredAt: ticket.createdAt,
          comment: route.request().postDataJSON().comment,
          diagnosis: null,
        };
        history.push(event);
        return route.fulfill({ status: 201, json: event });
      }
      if (url.pathname === "/api/tickets/9/assignee") {
        const target =
          route.request().postDataJSON().operatorId === 3
            ? nextOperator
            : operator;
        if (ticket.assignee?.id === target.id)
          return route.fulfill({ json: { changed: false, ticket } });
        const eventType = ticket.assignee ? "REASSIGNED" : "ASSIGNED";
        ticket.assignee = target;
        history.push({
          id: "2",
          eventType,
          actor,
          occurredAt: ticket.createdAt,
          comment: null,
          diagnosis: null,
        });
        return route.fulfill({ json: { changed: true, ticket } });
      }
      if (url.pathname === "/api/tickets/9/transitions") {
        const input = route.request().postDataJSON();
        ticket.status = input.targetStatus;
        history.push({
          id: String(history.length + 1),
          eventType: "STATUS_CHANGED",
          actor,
          occurredAt: ticket.createdAt,
          comment: input.comment ?? null,
          diagnosis: input.diagnosis ?? null,
        });
        return route.fulfill({ json: ticket });
      }
      return route.fulfill({ status: 404, json: { error: "Route not found" } });
    });
    await page.goto("http://127.0.0.1:5173");
    async function checkAccessibility(label) {
      const result = await new AxeBuilder({ page }).analyze();
      const violations = result.violations
        .filter(
          (item) => item.impact === "critical" || item.impact === "serious",
        )
        .map((item) => ({
          id: item.id,
          nodes: item.nodes.map((node) => node.html),
        }));
      assert.deepEqual(
        violations,
        [],
        `${label} accessibility issues at ${width}px`,
      );
    }
    await page.getByLabel("Email").waitFor();
    await checkAccessibility("Sign in");
    if (width === 1440 || width === 390)
      await page.screenshot({
        path: join(tmpdir(), `fractal-login-${width}.png`),
      });
    await page.getByLabel("Email").fill("alex@example.test");
    await page.getByLabel("Password").fill("fixture");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("button", { name: "Date range" }).click();
    await page.getByRole("dialog", { name: "Filter tickets" }).waitFor();
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute("name")),
      "from",
    );
    await page
      .getByRole("dialog", { name: "Filter tickets" })
      .getByRole("button", { name: "Cancel" })
      .click();
    await page.getByRole("button", { name: "All statuses" }).click();
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute("name")),
      "status",
    );
    await page
      .getByRole("dialog", { name: "Filter tickets" })
      .getByRole("button", { name: "Cancel" })
      .click();
    if (width < 1100) {
      await page
        .getByRole("button", { name: "New ticket", exact: true })
        .click();
      await checkAccessibility("Ticket creation dialog");
      assert.equal(
        await page.evaluate(() => document.activeElement?.getAttribute("name")),
        "title",
      );
      await page.keyboard.press("Escape");
      await page
        .getByRole("dialog", { name: "New ticket" })
        .waitFor({ state: "detached" });
      assert.equal(
        await page.evaluate(() => document.activeElement?.textContent?.trim()),
        "New ticket",
      );
      await page
        .getByRole("button", { name: "New ticket", exact: true })
        .click();
    }
    await page.getByRole("heading", { name: "New ticket" }).waitFor();
    await page.getByLabel("Title", { exact: true }).fill("Printer offline");
    await page.getByLabel("Equipment or asset code").fill("PR-101");
    await page
      .getByLabel("Description", { exact: true })
      .fill("Printer stops during startup.");
    await page.getByRole("button", { name: "Create ticket" }).click();
    await page.getByRole("button", { name: /Printer offline/ }).waitFor();
    await checkAccessibility("Reporter workspace");
    if (width === 1440 || width === 390)
      await page.screenshot({
        path: join(tmpdir(), `fractal-reporter-${width}.png`),
      });
    if (width < 760)
      await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("button", { name: "Sign Out" }).click();
    await page.getByLabel("Email").fill("jordan@example.test");
    await page.getByLabel("Password").fill("fixture");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("button", { name: /Printer offline/ }).click();
    await page.getByRole("button", { name: "Assign operator" }).click();
    await checkAccessibility("Assignment dialog");
    await page.getByLabel("Choose operator").selectOption("2");
    await page.getByRole("button", { name: "Confirm assignment" }).click();
    await page.getByRole("button", { name: "Start Work" }).click();
    await checkAccessibility("Start work dialog");
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.getByRole("button", { name: "Assign to me" }).click();
    await page.getByText("Already assigned to this operator.").waitFor();
    assert.equal(history.length, 2);
    await page.getByRole("button", { name: "Start Work" }).click();
    await page.getByRole("button", { name: "Confirm start" }).click();
    await page
      .getByRole("dialog", { name: "Start work" })
      .waitFor({ state: "detached" });
    await page.getByLabel("Diagnosis").fill("Replaced the power supply");
    await page.getByRole("button", { name: "Resolve Ticket" }).click();
    await page.getByText("Replaced the power supply").waitFor();
    await checkAccessibility("Ticket details");
    assert.equal(history.length, 4);
    if (width === 1440 || width === 390)
      await page.screenshot({
        path: join(tmpdir(), `fractal-fixture-${width}.png`),
      });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    assert.equal(overflow, false, `Horizontal overflow at ${width}px`);
    await page.keyboard.press("Escape");
    await page
      .getByRole("dialog", { name: "Ticket details" })
      .waitFor({ state: "detached" });
    assert.equal(
      await page.getByRole("dialog", { name: "Ticket details" }).count(),
      0,
    );
    assert.equal(
      await page.evaluate(() => document.activeElement?.textContent?.trim()),
      "All tickets",
    );
    if (width < 760)
      await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("button", { name: "Sign Out" }).click();
    await page.getByLabel("Email").fill("alex@example.test");
    await page.getByLabel("Password").fill("fixture");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("button", { name: /Notifications/ }).click();
    await page
      .getByRole("button", { name: /STATUS CHANGED/ })
      .first()
      .click();
    await page.getByText("Replaced the power supply").waitFor();
    await page
      .getByLabel("Comment", { exact: true })
      .fill("Confirmed after repair.");
    await page.getByRole("button", { name: "Add comment" }).click();
    await page.getByText("Confirmed after repair.").waitFor();
    assert.equal(history.length, 5);
    // Start a fresh fixture state for a separate handoff scenario.
    await page
      .getByRole("dialog", { name: "Ticket details" })
      .getByRole("button", { name: "Close" })
      .click();
    ticket = { ...ticket, status: "PENDING", assignee: operator };
    history.length = 0;
    if (width < 760)
      await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("button", { name: "Sign Out" }).click();
    await page.getByLabel("Email").fill("jordan@example.test");
    await page.getByLabel("Password").fill("fixture");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("button", { name: /Printer offline/ }).click();
    await page.getByRole("button", { name: "Assign operator" }).click();
    await page.getByLabel("Choose operator").selectOption("3");
    await page.getByRole("button", { name: "Confirm assignment" }).click();
    await page.getByText("Assignee: Morgan Lee", { exact: true }).waitFor();
    assert.equal(
      await page.getByRole("button", { name: "Start Work" }).count(),
      0,
    );
    await page
      .getByRole("dialog", { name: "Ticket details" })
      .getByRole("button", { name: "Close" })
      .click();
    if (width < 760)
      await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("button", { name: "Sign Out" }).click();
    await page.getByLabel("Email").fill("morgan@example.test");
    await page.getByLabel("Password").fill("fixture");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("button", { name: /Printer offline/ }).click();
    await page.getByRole("button", { name: "Start Work" }).waitFor();
    console.log(`Browser fixture passed at ${width}px`);
    await context.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
