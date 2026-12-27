import { createPool, type Pool, type PoolOptions } from "mysql2/promise";
import { readDatabaseConfig } from "./env.ts";

export const poolSettings = {
  connectionLimit: 10,
  waitForConnections: true,
  queueLimit: 50,
  connectTimeout: 5000,
  charset: "UTF8MB4_0900_AI_CI",
  timezone: "Z",
  dateStrings: true,
  supportBigNumbers: true,
  bigNumberStrings: true,
  multipleStatements: false,
  ssl: { rejectUnauthorized: true, verifyIdentity: true },
} satisfies PoolOptions;

let pool: Pool | undefined;

// The server owns this pool. Repositories and the session store only borrow it.
export function getPool(): Pool {
  if (!pool) {
    const config = readDatabaseConfig();
    pool = createPool({
      ...poolSettings,
      host: config.DB_HOST,
      port: config.DB_PORT,
      database: config.DB_NAME,
      user: config.DB_USER,
      password: config.DB_PASSWORD,
    });
  }
  return pool;
}

export async function closePool() {
  const current = pool;
  pool = undefined;
  await current?.end();
}
