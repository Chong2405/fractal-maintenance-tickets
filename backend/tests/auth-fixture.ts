import type { Database } from "../src/repositories/database.ts";
import { createHash } from "node:crypto";
import session from "express-session";
import request from "supertest";
import type { Response } from "supertest";
import { vi } from "vitest";
import { createApp } from "../src/app.ts";
import { idleTimeout, sessionMiddleware } from "../src/config/session.ts";
import type { User } from "../src/types/tickets.ts";

const secret = createHash("sha256").update("auth test fixture").digest("hex");
const reporter: User = { id: 1, displayName: "Reporter", role: "REPORTER" };
const operator: User = { id: 2, displayName: "Operator", role: "OPERATOR" };
const reporterEmail = "reporter@example.invalid";
const operatorEmail = "operator@example.invalid";
const minute = 60_000;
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
  const users = {
    listDemoUsers: async () => [
      {
        id: 1,
        display_name: "Reporter",
        email: "alex@example.test",
        role: "REPORTER" as const,
      },
      {
        id: 2,
        display_name: "Operator",
        email: "jordan@example.test",
        role: "OPERATOR" as const,
      },
      {
        id: 3,
        display_name: "Morgan",
        email: "morgan@example.test",
        role: "OPERATOR" as const,
      },
      {
        id: 4,
        display_name: "Casey",
        email: "casey@example.test",
        role: "REPORTER" as const,
      },
    ],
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
    fail,
    advance: (ms: number) => {
      time += ms;
    },
  };
}

type Fixture = ReturnType<typeof setup>;
type Proof = { cookie: string; token: string };
const base = "/api/demo";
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
  const get = request(f.app).get(base + "/session");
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
function select(f: Fixture, p: Proof, identity: string) {
  return request(f.app)
    .put(base + "/identity")
    .set("Cookie", p.cookie)
    .set("X-CSRF-Token", p.token)
    .send({ identity });
}
async function chooseActor(f: Fixture, email = reporterEmail) {
  const first = await csrf(f);
  const prior = await select(f, first, "casey").expect(200);
  const anon = await csrf(f, sid(prior));
  const result = await select(
    f,
    anon,
    email === operatorEmail ? "jordan" : "alex",
  ).expect(200);
  return { anon, result, active: await csrf(f, sid(result)) };
}
export {
  type Fixture,
  minute,
  reporter,
  operator,
  operatorEmail,
  setup,
  cookies,
  sid,
  csrf,
  select,
  chooseActor,
  base,
};
