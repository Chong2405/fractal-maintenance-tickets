import { randomBytes } from "node:crypto";
import { argon2id, hash, verify } from "argon2";
import type { Request } from "express";
import { absoluteTimeout, idleTimeout } from "../config/session.ts";
import { HttpError } from "../middleware/http-error.ts";
import type { userRepository } from "../repositories/users.ts";

export type AuthUsers = Pick<
  ReturnType<typeof userRepository>,
  "findForAuthentication" | "findById"
>;
export type RenewSession = (id: string, time: number) => Promise<boolean>;
export interface AuthDependencies {
  users: AuthUsers;
  now?: () => number;
  renew: RenewSession;
}

const proof = () => randomBytes(32).toString("base64url");
let fallbackHash: Promise<string> | undefined;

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

export function destroySession(req: Request): Promise<void> {
  return new Promise((resolve, reject) =>
    req.session.destroy((error) => (error ? reject(error) : resolve())),
  );
}

export function authService({
  users,
  now = Date.now,
  renew,
}: AuthDependencies) {
  async function currentUser(req: Request, checkWriteProof?: () => void) {
    const auth = req.session.authentication;
    const time = now();
    if (!auth || time >= auth.absoluteUntil || time >= auth.idleUntil)
      throw new HttpError(401, "Authentication required");
    const user = await users.findById(auth.userId);
    if (!user) throw new HttpError(401, "Authentication required");
    checkWriteProof?.();
    if (!(await renew(req.sessionID, now())))
      throw new HttpError(401, "Authentication required");
    return user;
  }

  return {
    currentUser,
    async csrf(req: Request) {
      if (req.session.authentication) {
        try {
          await currentUser(req);
        } catch (error) {
          if (!(error instanceof HttpError && error.status === 401))
            throw error;
          await regenerate(req);
        }
      }
      if (!req.session.csrfToken) {
        req.session.csrfToken = proof();
        await save(req);
      }
      return req.session.csrfToken;
    },
    async assertAnonymous(req: Request) {
      if (!req.session.authentication) return;
      try {
        await currentUser(req);
      } catch (error) {
        if (!(error instanceof HttpError && error.status === 401)) throw error;
        throw new HttpError(403, "Invalid CSRF token");
      }
      throw new HttpError(409, "Sign out before signing in again");
    },
    async login(req: Request, email: string, password: string) {
      const record = await users.findForAuthentication(email);
      const encoded = record?.passwordHash.startsWith("$argon2id$")
        ? record.passwordHash
        : undefined;
      // For unknown accounts, spend comparable time on verification.
      const usableHash =
        encoded ??
        (await (fallbackHash ??= hash(randomBytes(32), { type: argon2id })));
      const valid = await verify(usableHash, password);
      if (!record || !encoded || !valid)
        throw new HttpError(401, "Invalid email or password");

      await regenerate(req);
      const time = now();
      req.session.authentication = {
        userId: record.user.id,
        idleUntil: time + idleTimeout,
        absoluteUntil: time + absoluteTimeout,
      };
      req.session.csrfToken = proof();
      await save(req);
      return record.user;
    },
  };
}
