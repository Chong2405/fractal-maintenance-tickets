import type { RequestHandler } from "express";
import { z } from "zod";
import { cookieScope, sessionCookieName } from "../config/session.ts";
import { HttpError } from "../middleware/http-error.ts";
import { type authService, destroySession } from "../services/auth.ts";

const loginBody = z.strictObject({
  email: z.email().max(254),
  password: z.string().min(1),
});

export function authControllers(
  auth: ReturnType<typeof authService>,
  production: boolean,
) {
  const csrf: RequestHandler = async (req, res) => {
    res.json({ csrfToken: await auth.csrf(req) });
  };
  const login: RequestHandler = async (req, res) => {
    await auth.assertAnonymous(req);
    const fields = loginBody.safeParse(req.body);
    if (!fields.success) throw new HttpError(422, "Invalid request");
    res.json(await auth.login(req, fields.data.email, fields.data.password));
  };
  const me: RequestHandler = (_req, res) => {
    res.json(res.locals.user);
  };
  const logout: RequestHandler = async (req, res) => {
    await destroySession(req);
    res
      .cookie(sessionCookieName, "", {
        ...cookieScope(production || req.secure),
        maxAge: 0,
      })
      .status(204)
      .end();
  };
  return { csrf, login, me, logout };
}
