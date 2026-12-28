import type { RequestHandler } from "express";
import { z } from "zod";
import { keys, type authService } from "../services/auth.ts";
import { HttpError } from "../middleware/http-error.ts";

const selection = z.strictObject({ identity: z.enum(keys) });

export function authControllers(auth: ReturnType<typeof authService>) {
  const session: RequestHandler = async (req, res) => {
    res.json(await auth.session(req));
  };
  const identity: RequestHandler = async (req, res) => {
    const input = selection.safeParse(req.body);
    if (!input.success) throw new HttpError(422, "Invalid demo identity");
    res.json(await auth.session(req, input.data.identity));
  };
  return { session, identity };
}
