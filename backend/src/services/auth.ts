import { randomBytes } from "node:crypto";
import type { Request } from "express";
import { absoluteTimeout, idleTimeout } from "../config/session.ts";
import { HttpError } from "../middleware/http-error.ts";
import type { userRepository } from "../repositories/users.ts";

export type AuthUsers = Pick<
  ReturnType<typeof userRepository>,
  "listDemoUsers"
>;
export type RenewSession = (id: string, time: number) => Promise<boolean>;
export interface AuthDependencies {
  users: AuthUsers;
  now?: () => number;
  renew: RenewSession;
}

const proof = () => randomBytes(32).toString("base64url");
export const keys = ["alex", "casey", "jordan", "morgan"] as const;

function regenerate(req: Request): Promise<void> {
  return new Promise((resolve, reject) =>
    req.session.regenerate((error) => (error ? reject(error) : resolve())),
  );
}

function save(req: Request): Promise<void> {
  return new Promise((resolve, reject) =>
    req.session.save((error) => (error ? reject(error) : resolve())),
  );
}

export function authService({
  users,
  now = Date.now,
  renew,
}: AuthDependencies) {
  async function roster() {
    const rows = await users.listDemoUsers();
    return keys.map((key, index) => {
      const row = rows.find((r) => r.email === key + "@example.test");
      if (!row || row.role !== (index < 2 ? "REPORTER" : "OPERATOR"))
        throw new HttpError(503, "Demo identities unavailable");
      return { key, id: row.id, displayName: row.display_name, role: row.role };
    });
  }

  async function currentUser(req: Request, checkWriteProof?: () => void) {
    const state = req.session.authentication;
    const time = now();
    if (
      !state?.demoKey ||
      time >= state.absoluteUntil ||
      time >= state.idleUntil
    )
      throw new HttpError(401, "Refresh the demo session");
    checkWriteProof?.();
    const actor = (await roster()).find(
      (r) => r.key === state.demoKey && r.id === state.userId,
    );
    if (!actor || !(await renew(req.sessionID, time)))
      throw new HttpError(401, "Refresh the demo session");
    return { id: actor.id, role: actor.role, displayName: actor.displayName };
  }

  async function session(req: Request, choice?: (typeof keys)[number]) {
    let active = req.session.authentication;
    if (!choice && active) {
      try {
        await currentUser(req);
      } catch (error) {
        if (!(error instanceof HttpError && error.status === 401)) throw error;
        active = undefined;
      }
    }
    const identities = await roster();
    const selected = identities.find(
      (r) => r.key === (choice ?? active?.demoKey ?? "alex"),
    );
    if (!selected) throw new HttpError(422, "Unknown demo identity");
    if (active?.demoKey !== selected.key || !req.session.csrfToken) {
      await regenerate(req);
      const time = now();
      req.session.authentication = {
        demoKey: selected.key,
        userId: selected.id,
        idleUntil: time + idleTimeout,
        absoluteUntil: time + absoluteTimeout,
      };
      req.session.csrfToken = proof();
      await save(req);
    }
    const { id, displayName, role } = selected;
    return {
      user: { id, displayName, role },
      identities,
      csrfToken: req.session.csrfToken,
    };
  }
  return { currentUser, session };
}
