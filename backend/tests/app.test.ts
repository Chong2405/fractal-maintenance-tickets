import request from "supertest";
import { it } from "vitest";
import { app } from "../src/app.ts";

it("reports process health without exposing configuration", async () => {
  await request(app)
    .get("/api/health")
    .expect("Content-Type", /application\/json/)
    .expect(200, { status: "ok" });
});

it("returns a JSON error for an unknown route", async () => {
  await request(app)
    .get("/api/missing")
    .expect(404, { error: "Route not found" });
});

it("rejects malformed JSON without echoing the payload", async () => {
  await request(app)
    .post("/api/missing")
    .type("json")
    .send('{"incomplete":')
    .expect(400, { error: "Malformed JSON" });
});
