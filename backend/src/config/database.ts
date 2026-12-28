import { connect } from "node:net";
import { X509Certificate } from "node:crypto";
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

// Railway routes by private DNS. MySQL's generated certificate names the
// server separately, so pair that name with the CA from this exact volume.
export function transport(
  host: string,
  port: number,
  source: NodeJS.ProcessEnv,
) {
  const name = source.DB_TLS_NAME;
  const der = source.DB_CA_DER_BASE64;
  if (!name && !der) return { host };
  if (
    !name ||
    !der ||
    !host.endsWith(".railway.internal") ||
    !/^MySQL_Server_[0-9.]+_Auto_Generated_Server_Certificate$/.test(name)
  )
    throw new Error("Invalid private database TLS configuration");
  const ca = new X509Certificate(Buffer.from(der, "base64"));
  if (!ca.ca) throw new Error("Expected a MySQL issuing CA");
  return {
    host: name,
    ssl: { ...poolSettings.ssl, ca: ca.toString() },
    stream: () => connect({ host, port }),
  };
}

// The server owns this pool. Repositories and the session store only borrow it.
export function getPool(): Pool {
  if (!pool) {
    const config = readDatabaseConfig();
    pool = createPool({
      ...poolSettings,
      ...transport(config.DB_HOST, config.DB_PORT, process.env),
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
