import type { Database } from "../src/repositories/database.ts";
import { createHash } from "node:crypto";
import { argon2id, hash } from "argon2";
import session from "express-session";
import request from "supertest";
import type { Response } from "supertest";
import { beforeAll, vi } from "vitest";
import { createApp } from "../src/app.ts";
import { idleTimeout, sessionMiddleware } from "../src/config/session.ts";
import type { User } from "../src/types/tickets.ts";

const secret = createHash("sha256").update("auth test fixture").digest("hex");
const reporter: User = { id: 1, displayName: "Reporter", role: "REPORTER" };
const operator: User = { id: 2, displayName: "Operator", role: "OPERATOR" };
const reporterEmail = "reporter@example.invalid";
const operatorEmail = "operator@example.invalid";
const password = "synthetic fixture only";
const minute = 60_000;
let passwordHash: string;

beforeAll(async () => {
  passwordHash = await hash(password, { type: argon2id });
});

function setup(
  production = false,
  trustedProxies: string[] = [],
  ticketDatabase?: Database,
) {
  const rows = new Map<string, session.SessionData>();
  let time = 100_000_000;
  const fail = new Error("private persistence details");
  class TestStore extends session.Store {
    get(
      id: string,
      callback: (error: unknown, data?: session.SessionData | null) => void,
    ) {
      const row = rows.get(id);
      callback(null, row ? structuredClone(row) : null);
    }
    set(
      id: string,
      value: session.SessionData,
      callback: (error?: unknown) => void,
    ) {
      rows.set(id, structuredClone(value));
      callback();
    }
    destroy(id: string, callback: (error?: unknown) => void) {
      rows.delete(id);
      callback();
    }
  }
  const store = new TestStore();
  const findForAuthentication = vi.fn(async (email: string) => {
    const user =
      email === reporterEmail
        ? reporter
        : email === operatorEmail
          ? operator
          : null;
    return user ? { user, passwordHash } : null;
  });
  const users = {
    findForAuthentication,
    findById: async (id: number) =>
      [reporter, operator].find((user) => user.id === id) ?? null,
  };
  const renew = vi.fn(async (id: string, now: number) => {
    const auth = rows.get(id)?.authentication;
    if (!auth || now >= auth.idleUntil || now >= auth.absoluteUntil)
      return false;
    auth.idleUntil = Math.max(auth.idleUntil, now + idleTimeout);
    return true;
  });
  const app = createApp({
    session: sessionMiddleware(store, secret, production),
    dependencies: { users, renew, now: () => time },
    production,
    trustedProxies,
    ...(ticketDatabase && { ticketDatabase }),
  });
  return {
    app,
    rows,
    store,
    renew,
    findForAuthentication,
    fail,
    advance: (ms: number) => {
      time += ms;
    },
  };
}

type Fixture = ReturnType<typeof setup>;
type Proof = { cookie: string; token: string };
const base = "/api/auth";
function cookies(response: Response): string[] {
  const header: unknown = response.headers["set-cookie"];
  return Array.isArray(header) ? header : [];
}
function sid(response: Response) {
  const cookie = cookies(response)[0]?.split(";")[0];
  if (!cookie) throw new Error("Expected sid cookie");
  return cookie;
}
async function csrf(f: Fixture, cookie?: string): Promise<Proof> {
  const get = request(f.app).get(base + "/csrf");
  if (cookie) get.set("Cookie", cookie);
  const response = await get.expect(200).expect("Cache-Control", "no-store");
  const token: unknown = response.body.csrfToken;
  if (typeof token !== "string") throw new Error("Expected CSRF proof");
  return {
    cookie: cookies(response).length
      ? sid(response)
      : (cookie ?? sid(response)),
    token,
  };
}
function login(
  f: Fixture,
  p: Proof,
  body: object = { email: reporterEmail, password },
) {
  return request(f.app)
    .post(base + "/login")
    .set("Cookie", p.cookie)
    .set("X-CSRF-Token", p.token)
    .send(body);
}
function me(f: Fixture, cookie: string) {
  return request(f.app)
    .get(base + "/me")
    .set("Cookie", cookie);
}
function logout(f: Fixture, p: Proof) {
  return request(f.app)
    .post(base + "/logout")
    .set("Cookie", p.cookie)
    .set("X-CSRF-Token", p.token);
}
async function signIn(f: Fixture, email = reporterEmail) {
  const anon = await csrf(f);
  const result = await login(f, anon, { email, password })
    .expect(200)
    .expect("Cache-Control", "no-store");
  const cookie = sid(result);
  return { anon, result, active: await csrf(f, cookie) };
}

export {
  type Fixture,
  minute,
  reporter,
  operator,
  reporterEmail,
  operatorEmail,
  password,
  setup,
  cookies,
  sid,
  csrf,
  login,
  logout,
  me,
  signIn,
  base,
};
