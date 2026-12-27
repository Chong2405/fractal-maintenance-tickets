import { timingSafeEqual } from "node:crypto";
import type { Request, RequestHandler } from "express";
import type { authService } from "../services/auth.ts";
import type { Role, User } from "../types/tickets.ts";
import { HttpError } from "./http-error.ts";

declare module "express-serve-static-core" {
  interface Locals {
    user?: User;
  }
}

export const noStore: RequestHandler = (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
};

function checkCsrf(req: Request) {
  if (req.method !== "POST" && req.method !== "PUT") return;
  const token = req.get("X-CSRF-Token");
  const expected = req.session.csrfToken;
  if (
    !token ||
    !expected ||
    Buffer.byteLength(token) !== Buffer.byteLength(expected) ||
    !timingSafeEqual(Buffer.from(token), Buffer.from(expected))
  ) {
    throw new HttpError(403, "Invalid CSRF token");
  }
}

export const requireCsrf: RequestHandler = (req, _res, next) => {
  checkCsrf(req);
  next();
};

export function requireAuthentication(
  auth: ReturnType<typeof authService>,
): RequestHandler {
  return async (req, res, next) => {
    res.locals.user = await auth.currentUser(req, () => checkCsrf(req));
    next();
  };
}

export function requireRole(role: Role): RequestHandler {
  return (_req, res, next) => {
    if (!res.locals.user) throw new HttpError(401, "Authentication required");
    if (res.locals.user.role !== role)
      throw new HttpError(403, "Access denied");
    next();
  };
}
