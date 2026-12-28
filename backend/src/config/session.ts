import type { CookieOptions } from "express";
import session from "express-session";
import mysqlSession from "express-mysql-session";
import type { Pool } from "mysql2/promise";
import type { ResultSetHeader } from "mysql2";

export const idleTimeout = 30 * 60 * 1000;
export const absoluteTimeout = 8 * 60 * 60 * 1000;
export const sessionCookieName = "sid";
const expirationCheckInterval = 15 * 60 * 1000;

declare module "express-session" {
  interface SessionData {
    csrfToken?: string;
    authentication?: {
      userId: number;
      demoKey?: string;
      idleUntil: number;
      absoluteUntil: number;
    };
  }
}

export function cookieScope(secure: boolean): CookieOptions {
  return { httpOnly: true, sameSite: "lax", path: "/", secure };
}

export function sessionMiddleware(
  store: session.Store,
  secret: string,
  production: boolean,
) {
  return session({
    store,
    secret,
    name: sessionCookieName,
    resave: false,
    saveUninitialized: false,
    cookie: { ...cookieScope(production), secure: production ? true : "auto" },
  });
}

const MySqlStore = mysqlSession(session);

export async function createSessionStore(pool: Pool) {
  // pool.pool is the callback facade over the same connections used by repositories.
  const store = new MySqlStore(
    {
      createDatabaseTable: false,
      endConnectionOnClose: false,
      disableTouch: true,
      clearExpired: false,
      expiration: absoluteTimeout,
    },
    pool.pool,
  );
  await store.onReady();

  // Handle cleanup errors locally. The adapter's built-in timer has no rejection handler.
  let cleaning: Promise<void> | undefined;
  const timer = setInterval(() => {
    if (!cleaning) {
      cleaning = store
        .clearExpiredSessions()
        .catch(() => {
          console.error("Session cleanup failed");
        })
        .finally(() => {
          cleaning = undefined;
        });
    }
  }, expirationCheckInterval);
  timer.unref();

  return {
    store,
    async renew(sessionId: string, now: number): Promise<boolean> {
      // Update only a still-valid row. A concurrent identity change cannot be undone by this write.
      // The existing pool uses mysql2's default FOUND_ROWS flag so equal timestamps still match.
      const [result] = await pool.execute<ResultSetHeader>(
        `
        UPDATE sessions
        SET data = JSON_SET(data, '$.authentication.idleUntil',
          GREATEST(CAST(JSON_UNQUOTE(JSON_EXTRACT(data, '$.authentication.idleUntil')) AS UNSIGNED),
            CAST(? AS UNSIGNED)))
        WHERE session_id = ? AND expires >= ?
          AND CAST(JSON_UNQUOTE(JSON_EXTRACT(data, '$.authentication.idleUntil')) AS UNSIGNED) > ?
          AND CAST(JSON_UNQUOTE(JSON_EXTRACT(data, '$.authentication.absoluteUntil')) AS UNSIGNED) > ?
      `,
        [now + idleTimeout, sessionId, Math.round(now / 1000), now, now],
      );
      return result.affectedRows === 1;
    },
    async close() {
      clearInterval(timer);
      await cleaning;
      await store.close();
    },
  };
}
