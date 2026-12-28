import { afterEach, describe, expect, it, vi } from "vitest";
import {
  closePool,
  getPool,
  poolSettings,
  transport,
} from "../src/config/database.ts";
import { rootCertificates } from "node:tls";
import { X509Certificate } from "node:crypto";
import { readDatabaseConfig } from "../src/config/env.ts";
import { translateDatabaseError } from "../src/repositories/database.ts";

const fixture = {
  DB_HOST: "127.0.0.1",
  DB_PORT: "3307",
  DB_NAME: "synthetic",
  DB_USER: "test_user",
  DB_PASSWORD: "not-a-credential",
};

afterEach(async () => {
  await closePool();
  vi.unstubAllEnvs();
});

describe("database environment", () => {
  it("pairs private routing with the explicit issuer and TLS identity", () => {
    const name = "MySQL_Server_9.7.4_Auto_Generated_Server_Certificate";
    const cert = new X509Certificate(rootCertificates[0]!);
    const source = {
      DB_TLS_NAME: name,
      DB_CA_DER_BASE64: cert.raw.toString("base64"),
    };
    expect(transport("mysql.railway.internal", 3306, source)).toMatchObject({
      host: name,
      ssl: {
        ca: cert.toString(),
        verifyIdentity: true,
        rejectUnauthorized: true,
      },
    });
    expect(() =>
      transport("mysql.railway.internal", 3306, { DB_TLS_NAME: name }),
    ).toThrow();
    expect(() => transport("localhost", 3307, source)).toThrow();
  });
  it("parses the configured port and ignores unrelated settings", () => {
    expect(readDatabaseConfig({ ...fixture, OTHER: "unrelated" })).toEqual({
      ...fixture,
      DB_PORT: 3307,
    });
  });
  it.each(Object.keys(fixture))("requires %s", (key) => {
    expect(() => readDatabaseConfig({ ...fixture, [key]: " " })).toThrow(key);
  });
  it.each(["0", "65536", "3306", "3e3", "3307.5"])(
    "rejects invalid or reserved local port %s",
    (port) => {
      expect(() => readDatabaseConfig({ ...fixture, DB_PORT: port })).toThrow(
        "DB_PORT",
      );
    },
  );
  it("rejects root and names only the invalid settings", () => {
    expect(() =>
      readDatabaseConfig({
        ...fixture,
        DB_USER: " ROOT ",
        DB_HOST: "mysql://invalid",
      }),
    ).toThrow(/^Invalid or missing environment variables: DB_HOST, DB_USER$/);
  });
  it("shares a lazy pool and closes it only once", async () => {
    for (const [key, value] of Object.entries(fixture)) vi.stubEnv(key, value);
    const pool = getPool();
    const end = vi.spyOn(pool, "end");
    expect(getPool()).toBe(pool);
    expect(poolSettings).toMatchObject({
      timezone: "Z",
      dateStrings: true,
      bigNumberStrings: true,
      supportBigNumbers: true,
      multipleStatements: false,
      ssl: { rejectUnauthorized: true, verifyIdentity: true },
    });
    await closePool();
    await closePool();
    expect(end).toHaveBeenCalledTimes(1);
  });
});

it.each([
  [51001, "ACTOR_NOT_FOUND", 401],
  [51002, "FORBIDDEN_ROLE", 403],
  [51003, "TICKET_NOT_FOUND", 404],
  [51004, "TICKET_INACCESSIBLE", 404],
  [51005, "INVALID_OPERATOR", 422],
  [51006, "TICKET_RESOLVED", 409],
  [51007, "TICKET_UNASSIGNED", 409],
  [51008, "NOT_CURRENT_ASSIGNEE", 403],
  [51009, "INVALID_TRANSITION", 409],
  [51010, "INVALID_INPUT", 422],
  [51011, "INVALID_DIAGNOSIS", 422],
])(
  "translates numeric procedure error %i without trusting driver text",
  (errno, code, httpStatus) => {
    const error = translateDatabaseError({
      errno,
      sqlMessage: "private",
      sql: "internal",
      sqlState: "45000",
    });
    expect(error).toMatchObject({ code, httpStatus });
    expect(JSON.stringify(error)).not.toMatch(/private|internal|45000/);
  },
);
