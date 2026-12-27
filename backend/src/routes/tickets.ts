import { Router } from "express";
import { ticketControllers } from "../controllers/tickets.ts";
import { requireAuthentication, requireRole } from "../middleware/auth.ts";
import type { Database } from "../repositories/database.ts";
import type { authService } from "../services/auth.ts";
import { ticketService } from "../services/tickets.ts";

export function ticketRouter(
  auth: ReturnType<typeof authService>,
  db: Database,
) {
  const router = Router();
  const controller = ticketControllers(ticketService(db));
  const authenticated = requireAuthentication(auth);
  router.post("/", authenticated, requireRole("REPORTER"), controller.create);
  router.get(
    "/operators",
    authenticated,
    requireRole("OPERATOR"),
    controller.operators,
  );
  router.put(
    "/:ticketId/assignee",
    authenticated,
    requireRole("OPERATOR"),
    controller.assign,
  );
  router.get("/", authenticated, controller.list);
  router.get("/:ticketId", authenticated, controller.detail);
  return router;
}
