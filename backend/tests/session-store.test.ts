import { createPool } from "mysql2/promise";
import { expect, it, vi } from "vitest";
import { createSessionStore, idleTimeout } from "../src/config/session.ts";
import { readAuthConfig } from "../src/config/env.ts";

it("validates signing and proxy settings without revealing their values", () => {
  expect(() => readAuthConfig({ SESSION_SECRET: "short-value" })).toThrow(
    "Invalid or missing environment variables: SESSION_SECRET",
  );
  const SESSION_SECRET = "x".repeat(32);
  expect(() => readAuthConfig({ SESSION_SECRET, TRUST_PROXY: "true" })).toThrow(
    "TRUST_PROXY",
  );
  expect(() =>
    readAuthConfig({ SESSION_SECRET, TRUST_PROXY: "0.0.0.0/0" }),
  ).toThrow("TRUST_PROXY");
  expect(
    readAuthConfig({ SESSION_SECRET, TRUST_PROXY: "10.0.0.20, fd00::10/128" })
      .TRUST_PROXY,
  ).toEqual(["10.0.0.20", "fd00::10/128"]);
});

it("initializes the actual adapter without DDL and shuts down without closing its shared pool", async () => {
  vi.useFakeTimers();
  const pool = createPool({ host: "127.0.0.1", port: 3307 });
  const query = vi.spyOn(pool.pool, "query");
  const end = vi.spyOn(pool.pool, "end");
  const sessions = await createSessionStore(pool);
  try {
    expect(sessions.store.connection).toBe(pool.pool);
    expect(sessions.store.options).toMatchObject({
      createDatabaseTable: false,
      endConnectionOnClose: false,
      disableTouch: true,
    });
    expect(query).not.toHaveBeenCalled();
    const sweep = vi
      .spyOn(sessions.store, "clearExpiredSessions")
      .mockResolvedValue();
    await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
    expect(sweep).toHaveBeenCalledTimes(1);
    await sessions.close();
    await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
    expect(sweep).toHaveBeenCalledTimes(1);
    expect(end).not.toHaveBeenCalled();
  } finally {
    await sessions.close();
    await pool.end();
    vi.useRealTimers();
  }
});

it("renews only an existing row with both deadlines still active", async () => {
  const pool = createPool({ host: "127.0.0.1", port: 3307 });
  const execute = vi
    .spyOn(pool, "execute")
    .mockResolvedValueOnce([
      {
        constructor: { name: "ResultSetHeader" },
        affectedRows: 1,
        fieldCount: 0,
        insertId: 0,
        info: "",
        serverStatus: 0,
        warningStatus: 0,
        changedRows: 1,
      },
      [],
    ])
    .mockResolvedValueOnce([
      {
        constructor: { name: "ResultSetHeader" },
        affectedRows: 0,
        fieldCount: 0,
        insertId: 0,
        info: "",
        serverStatus: 0,
        warningStatus: 0,
        changedRows: 0,
      },
      [],
    ]);
  const sessions = await createSessionStore(pool);
  try {
    const time = 1780000000000;
    expect(await sessions.renew("fixture-id", time)).toBe(true);
    expect(await sessions.renew("fixture-id", time)).toBe(false);
    const [sql, args] = execute.mock.calls[0] ?? [];
    expect(sql).toMatch(/UPDATE sessions/);
    expect(sql).toContain("CAST(? AS UNSIGNED)");
    expect(sql).toMatch(/idleUntil'\)\) AS UNSIGNED\) > \?/);
    expect(sql).toMatch(/absoluteUntil'\)\) AS UNSIGNED\) > \?/);
    expect(args).toEqual([
      time + idleTimeout,
      "fixture-id",
      time / 1000,
      time,
      time,
    ]);
  } finally {
    await sessions.close();
    await pool.end();
  }
});
