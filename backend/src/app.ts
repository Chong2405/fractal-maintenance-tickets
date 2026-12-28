import { fileURLToPath } from "node:url";
import type { Database } from "./repositories/database.ts";
import { ticketRouter } from "./routes/tickets.ts";
import express, { type RequestHandler } from "express";
import { handleError, notFound } from "./middleware/errors.ts";
import {
  noStore,
  requireAuthentication,
  requireRole,
} from "./middleware/auth.ts";
import { ticketControllers } from "./controllers/tickets.ts";
import { ticketService } from "./services/tickets.ts";
import { api } from "./routes/api.ts";
import { authRouter } from "./routes/auth.ts";
import { authService, type AuthDependencies } from "./services/auth.ts";

interface AuthOptions {
  session: RequestHandler;
  ticketDatabase?: Database;
  dependencies: AuthDependencies;
  production: boolean;
  trustedProxies?: string[];
}

export function createApp(auth?: AuthOptions) {
  const app = express();
  app.disable("x-powered-by");
  if (auth?.trustedProxies?.length) app.set("trust proxy", auth.trustedProxies);
  if (auth) {
    const service = authService(auth.dependencies);
    if (auth.ticketDatabase) {
      app.get(
        "/api/notifications",
        noStore,
        auth.session,
        requireAuthentication(service),
        ticketControllers(ticketService(auth.ticketDatabase)).notifications,
      );
      app.get(
        "/api/operators",
        noStore,
        auth.session,
        requireAuthentication(service),
        requireRole("OPERATOR"),
        ticketControllers(ticketService(auth.ticketDatabase)).operators,
      );
      // Valid JSON primitives must reach the ticket schema for a 422.
      app.use(
        "/api/tickets",
        noStore,
        express.json({ strict: false }),
        auth.session,
        ticketRouter(service, auth.ticketDatabase),
      );
    }
    app.use(
      "/api/demo",
      noStore,
      express.json(),
      auth.session,
      authRouter(service),
    );
  }
  app.use(express.json());
  app.use("/api", api);
  if (auth?.production) {
    const assets = fileURLToPath(
      new URL("../../frontend/dist/", import.meta.url),
    );
    const serve = express.static(assets, { redirect: false });
    app.use((req, res, next) => {
      if (/^\/api(?:\/|$)/i.test(req.path)) return next();
      serve(req, res, next);
    });
  }
  app.use(notFound);
  app.use(handleError);
  return app;
}

export const app = createApp();
