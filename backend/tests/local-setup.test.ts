import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("fails before local setup when the independently verified CA is missing", () => {
  const env = { ...process.env };
  delete env.FRACTAL_LOCAL_CA;
  const privateFile = fileURLToPath(new URL("../.env", import.meta.url));
  const existed = existsSync(privateFile);
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL("../scripts/setup-local.mjs", import.meta.url))],
    { env, input: "synthetic\n", encoding: "utf8", timeout: 10000 },
  );
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain("FRACTAL_LOCAL_CA");
  expect(existsSync(privateFile)).toBe(existed);
});

it("refuses the live test runner without an independently verified CA", () => {
  const env = { ...process.env };
  delete env.FRACTAL_LOCAL_CA;
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL("../scripts/test-live.mjs", import.meta.url))],
    { env, input: "synthetic\n", encoding: "utf8", timeout: 10000 },
  );
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain("FRACTAL_LOCAL_CA");
});

it("refuses the local launcher when required settings are missing", () => {
  const env = { ...process.env };
  for (const name of [
    "DB_HOST",
    "DB_PORT",
    "DB_NAME",
    "DB_USER",
    "DB_PASSWORD",
    "SESSION_SECRET",
  ])
    delete env[name];
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL("../scripts/start-local.mjs", import.meta.url))],
    { env, encoding: "utf8", timeout: 10000 },
  );
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain("Missing local settings");
});
