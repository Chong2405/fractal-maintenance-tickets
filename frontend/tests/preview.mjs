/* global console */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chromium } from "@playwright/test";
import { preview } from "vite";

const api = createServer((req, res) => {
  res.writeHead(req.url === "/api/health" ? 200 : 404, {
    "Content-Type": "application/json",
  });
  res.end(
    JSON.stringify(
      req.url === "/api/health"
        ? { status: "ok" }
        : { error: "Route not found" },
    ),
  );
});
let site, browser;
try {
  await new Promise((ok, fail) =>
    api.once("error", fail).listen(3000, "127.0.0.1", ok),
  );
  site = await preview({
    preview: { host: "127.0.0.1", port: 4173, strictPort: true },
  });
  browser = await chromium.launch({
    executablePath:
      "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    headless: true,
  });
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:4173");
  await page.getByRole("heading", { name: "Maintenance tickets" }).waitFor();
  await page.reload();
  const response = await page.request.get("http://127.0.0.1:4173/api/health");
  assert.equal(response.status(), 200);
  assert.deepEqual(await response.json(), { status: "ok" });
  const missing = await page.request.get("http://127.0.0.1:4173/api/missing");
  assert.equal(missing.status(), 404);
  assert.deepEqual(await missing.json(), { error: "Route not found" });
  console.log(
    "Built preview, reload and local proxy passed with a simulated API.",
  );
} finally {
  await browser?.close();
  if (site)
    await new Promise((resolveClose) => site.httpServer.close(resolveClose));
  if (api.listening)
    await new Promise((resolveClose) => api.close(resolveClose));
}
