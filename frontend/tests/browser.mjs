/* global URL, document, window, console */
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { createServer } from "vite";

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
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/auth/me")
        return route.fulfill({
          status: 401,
          json: { error: "Authentication required" },
        });
      if (url.pathname === "/api/auth/csrf")
        return route.fulfill({ json: { csrfToken: "browser-fixture" } });
      if (url.pathname === "/api/auth/login")
        return route.fulfill({
          json: { id: 1, displayName: "Alex Reed", role: "REPORTER" },
        });
      if (
        url.pathname === "/api/tickets" ||
        url.pathname === "/api/notifications"
      )
        return route.fulfill({ json: [] });
      return route.fulfill({ status: 404, json: { error: "Route not found" } });
    });
    await page.goto("http://127.0.0.1:5173");
    await page.getByLabel("Email").fill("alex@example.test");
    await page.getByLabel("Password").fill("fixture");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByText("New ticket").waitFor();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    assert.equal(overflow, false, `Horizontal overflow at ${width}px`);
    console.log(`Browser fixture passed at ${width}px`);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
