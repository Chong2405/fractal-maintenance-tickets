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
  router.put(
    "/:ticketId/assignee",
    authenticated,
    requireRole("OPERATOR"),
    controller.assign,
  );
  router.get("/", authenticated, controller.list);
  router.post(
    "/:ticketId/transitions",
    authenticated,
    requireRole("OPERATOR"),
    controller.changeStatus,
  );
  router.get("/:ticketId/history", authenticated, controller.history);
  router.post("/:ticketId/comments", authenticated, controller.addComment);
  router.get("/:ticketId", authenticated, controller.detail);
  return router;
}
