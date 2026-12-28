import { accessSync, constants } from "node:fs";
import { spawn } from "node:child_process";
import process from "node:process";
import console from "node:console";

const required = [
  "DB_HOST",
  "DB_PORT",
  "DB_NAME",
  "DB_USER",
  "DB_PASSWORD",
  "SESSION_SECRET",
];
const missing = required.filter((name) => !process.env[name]);
if (missing.length)
  throw new Error(`Missing local settings: ${missing.join(", ")}`);
if (process.env.NODE_ENV === "production")
  throw new Error("The local launcher requires a non-production environment");
if (process.env.NODE_EXTRA_CA_CERTS) {
  try {
    accessSync(process.env.NODE_EXTRA_CA_CERTS, constants.R_OK);
  } catch {
    throw new Error("The configured local CA file is not readable");
  }
}
const source = process.argv.slice(2);
if (source.length > 1 || (source.length === 1 && source[0] !== "--source"))
  throw new Error("Invalid local launcher arguments");
// The parent loads .env; the child inherits its CA path before Node initializes TLS.
const args = source.length ? ["src/server.ts"] : ["dist/server.js"];
const child = spawn(process.execPath, args, {
  env: { ...process.env, FRACTAL_LOCAL_LAUNCH: "1" },
  stdio: ["inherit", "inherit", "inherit", "ipc"],
  windowsHide: true,
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    if (child.connected) child.send("shutdown");
    else child.kill(signal);
  });
child.once("error", () => {
  console.error("Local server could not be started");
  process.exitCode = 1;
});
child.once("exit", (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
