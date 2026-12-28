import request from "supertest";
import { expect, it } from "vitest";
import {
  setup,
  csrf,
  select,
  sid,
  minute,
  reporter,
  operator,
  base,
} from "./auth-fixture.ts";

it("opens directly and restores the selected persona with no password fields", async () => {
  const f = setup();
  const first = await request(f.app)
    .get(base + "/session")
    .expect(200);
  expect(first.body.user).toEqual(reporter);
  expect(first.body.identities).toHaveLength(4);
  expect(first.text).not.toMatch(/email|password/i);
  const proof = await csrf(f, sid(first));
  const selected = await select(f, proof, "jordan").expect(200);
  expect(selected.body.user).toEqual(operator);
  expect(sid(selected)).not.toBe(proof.cookie);
  expect(selected.body.csrfToken).not.toBe(proof.token);
  await select(f, proof, "alex").expect(401);
  const active = await csrf(f, sid(selected));
  const same = await select(f, active, "jordan").expect(200);
  expect(same.body.csrfToken).toBe(active.token);
  expect(same.body.user).toEqual(operator);
  await select(f, { ...active, token: proof.token }, "alex").expect(403);
});
it.each(["root", "1", "JORDAN", ""])(
  "rejects %s as a demo selection",
  async (identity) => {
    const f = setup();
    const p = await csrf(f);
    await select(f, p, identity).expect(422);
    expect(await csrf(f, p.cookie)).toEqual(p);
  },
);
it("requires CSRF and rejects role injection", async () => {
  const f = setup();
  const p = await csrf(f);
  await select(f, { ...p, token: "invalid" }, "morgan").expect(403);
  await request(f.app)
    .put(base + "/identity")
    .set("Cookie", p.cookie)
    .set("X-CSRF-Token", p.token)
    .send({ identity: "alex", role: "OPERATOR" })
    .expect(422);
});
it("renews idle selection without extending its absolute deadline", async () => {
  const f = setup();
  const p = await csrf(f);
  for (let i = 0; i < 23; i++) {
    f.advance(20 * minute);
    expect(await csrf(f, p.cookie)).toEqual(p);
  }
  f.advance(20 * minute);
  await select(f, p, "casey").expect(401);
  expect((await csrf(f, p.cookie)).token).not.toBe(p.token);
});
it("resets to Alex after inactivity", async () => {
  const f = setup();
  const result = await select(f, await csrf(f), "morgan").expect(200);
  f.advance(30 * minute);
  const next = await request(f.app)
    .get(base + "/session")
    .set("Cookie", sid(result))
    .expect(200);
  expect(next.body.user).toEqual(reporter);
});
it("does not expose legacy password endpoints", async () => {
  const f = setup();
  for (const path of ["login", "logout"])
    await request(f.app)
      .post("/api/auth/" + path)
      .expect(404);
  for (const path of ["csrf", "me"])
    await request(f.app)
      .get("/api/auth/" + path)
      .expect(404);
});
it("sets secure cookies behind a trusted HTTPS ingress", async () => {
  const f = setup(true, ["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
  const r = await request(f.app)
    .get(base + "/session")
    .set("X-Forwarded-Proto", "https")
    .expect(200);
  expect(String(r.headers["set-cookie"])).toMatch(
    /HttpOnly.*Secure.*SameSite=Lax/,
  );
});
