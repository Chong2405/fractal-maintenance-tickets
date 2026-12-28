import { Router } from "express";
import { authControllers } from "../controllers/auth.ts";
import { requireAuthentication } from "../middleware/auth.ts";
import type { authService } from "../services/auth.ts";

export function authRouter(auth: ReturnType<typeof authService>) {
  const router = Router();
  const controller = authControllers(auth);
  router.get("/session", controller.session);
  router.put("/identity", requireAuthentication(auth), controller.identity);
  return router;
}
