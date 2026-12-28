import { createApp } from "./app.ts";
import { env, readAuthConfig } from "./config/env.ts";
import { closePool, getPool } from "./config/database.ts";
import { createSessionStore, sessionMiddleware } from "./config/session.ts";
import { userRepository } from "./repositories/users.ts";

const config = readAuthConfig();
const pool = getPool();
const sessions = await createSessionStore(pool);
const production = env.NODE_ENV === "production";
const app = createApp({
  ticketDatabase: pool,
  session: sessionMiddleware(sessions.store, config.SESSION_SECRET, production),
  dependencies: { users: userRepository(pool), renew: sessions.renew },
  production,
  trustedProxies: config.TRUST_PROXY,
});

async function closeResources() {
  try {
    await sessions.close();
  } finally {
    await closePool();
  }
}

function reportShutdownFailure() {
  console.error("Application shutdown failed");
  process.exitCode = 1;
}

function reportListening() {
  console.log(`API listening on port ${env.PORT}`);
}
const server =
  env.NODE_ENV === "production"
    ? app.listen(env.PORT, reportListening)
    : app.listen(env.PORT, "127.0.0.1", reportListening);
let closing = false;

function shutdown() {
  if (closing) return;
  closing = true;
  server.close(() => {
    void closeResources()
      .catch(reportShutdownFailure)
      .finally(() => {
        if (
          env.NODE_ENV !== "production" &&
          process.env.FRACTAL_LOCAL_LAUNCH === "1" &&
          process.connected
        )
          process.disconnect();
      });
  });
}

server.on("error", () => {
  console.error("HTTP server failed");
  process.exitCode = 1;
  shutdown();
});
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
if (env.NODE_ENV !== "production" && process.env.FRACTAL_LOCAL_LAUNCH === "1")
  process.on("message", (message) => {
    if (message === "shutdown") shutdown();
  });
