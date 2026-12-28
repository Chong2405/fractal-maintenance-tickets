import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("serves health on loopback and shuts down through local IPC without a database", async () => {
  const probe = createServer();
  await new Promise<void>((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", resolve);
  });
  const address = probe.address();
  if (!address || typeof address === "string")
    throw new Error("Unable to reserve a test port");
  const port = address.port;
  await new Promise<void>((resolve, reject) =>
    probe.close((error) => (error ? reject(error) : resolve())),
  );
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: "test",
    PORT: String(port),
    DB_HOST: "localhost",
    DB_PORT: "3307",
    DB_NAME: "fixture",
    DB_USER: "fixture",
    DB_PASSWORD: "synthetic fixture",
    SESSION_SECRET: "synthetic-session-fixture-32-characters",
    FRACTAL_LOCAL_LAUNCH: "1",
  };
  delete env.NODE_EXTRA_CA_CERTS;
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL("../src/server.ts", import.meta.url))],
    { env, stdio: ["ignore", "pipe", "pipe", "ipc"], windowsHide: true },
  );
  const stopped = once(child, "exit");
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("Server did not start")),
        10000,
      );
      child.once("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.once("exit", () => {
        clearTimeout(timer);
        reject(new Error("Server exited before readiness"));
      });
      child.stdout!.on("data", (data: Buffer) => {
        if (data.toString().includes("API listening")) {
          clearTimeout(timer);
          resolve();
        }
      });
    });
    const response = await fetch(`http://127.0.0.1:${port}/api/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
    child.send("shutdown");
    const [code] = await stopped;
    expect(code).toBe(0);
  } finally {
    if (child.exitCode === null) child.kill();
  }
}, 15000);
