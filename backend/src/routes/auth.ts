import { Router } from "express";
import { authControllers } from "../controllers/auth.ts";
import { requireAuthentication, requireCsrf } from "../middleware/auth.ts";
import type { authService } from "../services/auth.ts";

export function authRouter(
  auth: ReturnType<typeof authService>,
  production: boolean,
) {
  const router = Router();
  const controller = authControllers(auth, production);
  const authenticated = requireAuthentication(auth);
  router.get("/csrf", controller.csrf);
  router.post("/login", requireCsrf, controller.login);
  router.get("/me", authenticated, controller.me);
  router.post("/logout", authenticated, controller.logout);
  return router;
}
