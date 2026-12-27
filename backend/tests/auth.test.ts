import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { absoluteTimeout, idleTimeout } from "../src/config/session.ts";
import {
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
} from "./auth-fixture.ts";
let f: Fixture;
beforeEach(() => {
  f = setup();
});

it("issues reusable anonymous CSRF proof, host-only cookies and no-store responses", async () => {
  const response = await request(f.app)
    .get(base + "/csrf")
    .expect(200)
    .expect("Cache-Control", "no-store");
  const cookie = cookies(response)[0];
  expect(cookie).toMatch(/^sid=[^;]+; Path=\/; HttpOnly; SameSite=Lax$/);
  expect(await csrf(f, sid(response))).toEqual({
    cookie: sid(response),
    token: response.body.csrfToken,
  });
  await me(f, sid(response))
    .expect(401, { error: "Authentication required" })
    .expect("Cache-Control", "no-store");
});

it("sets Secure behind configured HTTPS ingress and ignores forwarded HTTPS from untrusted peers", async () => {
  const trusted = setup(true, ["127.0.0.1/32", "::1"]);
  const secured = await request(trusted.app)
    .get(base + "/csrf")
    .set("X-Forwarded-Proto", "https")
    .expect(200);
  expect(cookies(secured)[0]).toMatch(/; HttpOnly; Secure; SameSite=Lax$/);
  const untrusted = await request(setup(true).app)
    .get(base + "/csrf")
    .set("X-Forwarded-Proto", "https")
    .expect(200);
  expect(cookies(untrusted)).toEqual([]);
});

it.each([
  [reporterEmail, reporter],
  [operatorEmail, operator],
] as const)(
  "signs in %s and rotates the cookie and proof",
  async (email, user) => {
    const { anon, result, active } = await signIn(f, email);
    expect(result.body).toEqual(user);
    expect(active.cookie).not.toBe(anon.cookie);
    expect(active.token).not.toBe(anon.token);
    expect(f.rows.size).toBe(1);
    await me(f, anon.cookie).expect(401);
    await me(f, active.cookie)
      .expect(200, user)
      .expect("Cache-Control", "no-store");
    await login(f, anon, { email, password }).expect(403);
    await logout(f, { cookie: active.cookie, token: anon.token }).expect(403);
  },
);

it.each([
  { email: "bad", password },
  { email: reporterEmail },
  { password },
  { email: reporterEmail, password: "" },
  { email: reporterEmail, password, role: "OPERATOR" },
  { email: reporterEmail, password: 45 },
])("rejects an invalid login body before repository access", async (body) => {
  await login(f, await csrf(f), body).expect(422, { error: "Invalid request" });
  expect(f.findForAuthentication).not.toHaveBeenCalled();
});

it("uses the same credentials error for an unknown account and a bad password", async () => {
  const anon = await csrf(f);
  await login(f, anon, { email: "unknown@example.invalid", password }).expect(
    401,
    { error: "Invalid email or password" },
  );
  await login(f, anon, { email: reporterEmail, password: "wrong" }).expect(
    401,
    { error: "Invalid email or password" },
  );
  await me(f, anon.cookie).expect(401);
});

it("rejects every missing, unbound or incorrect login proof", async () => {
  const anon = await csrf(f);
  await request(f.app)
    .post(base + "/login")
    .set("Cookie", anon.cookie)
    .send({ email: reporterEmail, password })
    .expect(403);
  await login(f, { ...anon, token: "wrong" }).expect(403, {
    error: "Invalid CSRF token",
  });
  await request(f.app)
    .post(base + "/login")
    .set("X-CSRF-Token", anon.token)
    .send({ email: reporterEmail, password })
    .expect(403);
  expect(f.findForAuthentication).not.toHaveBeenCalled();
});

it.each([reporterEmail, operatorEmail])(
  "preserves the session when already signed in and logging in as %s",
  async (email) => {
    const { active } = await signIn(f);
    await login(f, { ...active, token: "invalid" }, { email, password }).expect(
      403,
    );
    const repeat = await login(f, active, { email, password }).expect(409, {
      error: "Sign out before signing in again",
    });
    expect(cookies(repeat)).toEqual([]);
    expect(await csrf(f, active.cookie)).toEqual(active);
    await me(f, active.cookie).expect(200, reporter);
    expect(f.findForAuthentication).toHaveBeenCalledTimes(1);
  },
);

it("requires proof for logout and destroys the session before allowing another identity", async () => {
  const { active } = await signIn(f);
  await request(f.app)
    .post(base + "/logout")
    .set("Cookie", active.cookie)
    .expect(403);
  await me(f, active.cookie).expect(200, reporter);
  const response = await logout(f, active)
    .expect(204)
    .expect("Cache-Control", "no-store");
  expect(response.text).toBe("");
  expect(cookies(response)[0]).toMatch(
    /^sid=; Max-Age=0; Path=\/; Expires=.*; HttpOnly; SameSite=Lax$/,
  );
  await me(f, active.cookie).expect(401);
  await logout(f, active).expect(401);
  const { active: next } = await signIn(f, operatorEmail);
  await me(f, next.cookie).expect(200, operator);
});

it("rejects an in-flight identity request when logout removes its row first", async () => {
  const { active } = await signIn(f);
  const renew = f.renew.getMockImplementation();
  if (!renew) throw new Error("Expected renewal implementation");
  let announce = () => {};
  let release = () => {};
  const waiting = new Promise<void>((resolve) => {
    announce = resolve;
  });
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  f.renew.mockImplementationOnce(async (id, now) => {
    announce();
    await released;
    return renew(id, now);
  });
  const pending = me(f, active.cookie).then((response) => response);
  try {
    await waiting;
    await logout(f, active).expect(204);
  } finally {
    release();
  }
  expect((await pending).status).toBe(401);
  expect(f.rows.size).toBe(0);
});

describe("server-side expiration", () => {
  it("rejects at exactly 30 minutes and requires fresh proof and a fresh login", async () => {
    const { active } = await signIn(f);
    f.advance(idleTimeout);
    await me(f, active.cookie).expect(401);
    await me(f, active.cookie).expect(401);
    await login(f, active).expect(403);
    const renewed = await csrf(f, active.cookie);
    expect(renewed.cookie).not.toBe(active.cookie);
    const result = await login(f, renewed).expect(200, reporter);
    await me(f, sid(result)).expect(200, reporter);
    await me(f, active.cookie).expect(401);
  });

  it("renews idle at minute 29, then again at minute 31", async () => {
    const { active } = await signIn(f);
    f.advance(29 * minute);
    await me(f, active.cookie).expect(200);
    f.advance(2 * minute);
    await me(f, active.cookie).expect(200);
    f.advance(idleTimeout);
    await me(f, active.cookie).expect(401);
  });

  it("rejects at exactly eight hours despite continued activity", async () => {
    const { active } = await signIn(f);
    for (let elapsed = 20; elapsed <= 460; elapsed += 20) {
      f.advance(20 * minute);
      await me(f, active.cookie).expect(200);
    }
    f.advance(19 * minute);
    await me(f, active.cookie).expect(200);
    f.advance(absoluteTimeout - 479 * minute);
    await me(f, active.cookie).expect(401);
    await me(f, active.cookie).expect(401);
  });

  it("does not renew idle after failed CSRF validation", async () => {
    const { active } = await signIn(f);
    f.advance(29 * minute);
    await logout(f, { ...active, token: "wrong" }).expect(403);
    f.advance(minute);
    await me(f, active.cookie).expect(401);
  });
});

it("sanitizes session read, persist and destroy failures", async () => {
  const { active } = await signIn(f);
  const generic = { error: "Internal server error" };
  const destroy = vi
    .spyOn(f.store, "destroy")
    .mockImplementation((_id, cb) => cb(f.fail));
  await logout(f, active).expect(500, generic);
  destroy.mockRestore();
  const get = vi
    .spyOn(f.store, "get")
    .mockImplementation((_id, cb) => cb(f.fail));
  await me(f, active.cookie)
    .expect(500, generic)
    .expect("Cache-Control", "no-store");
  get.mockRestore();
  const set = vi
    .spyOn(f.store, "set")
    .mockImplementation((_id, _data, cb) => cb(f.fail));
  await request(f.app)
    .get(base + "/csrf")
    .expect(500, generic)
    .expect("Cache-Control", "no-store");
  set.mockRestore();
  f.renew.mockRejectedValueOnce(f.fail);
  await me(f, active.cookie).expect(500, generic);
});

it("applies no-store to auth parser errors and preserves health", async () => {
  await request(f.app)
    .post(base + "/login")
    .type("json")
    .send("{broken")
    .expect(400, { error: "Malformed JSON" })
    .expect("Cache-Control", "no-store");
  await request(f.app).get("/api/health").expect(200, { status: "ok" });
});
