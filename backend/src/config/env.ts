import { isIP } from "node:net";
import { z } from "zod";

const environmentSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
});

const required = z.string().trim().min(1);
const databaseSchema = z
  .object({
    DB_HOST: required.regex(/^[^\s/@]+$/),
    DB_PORT: z
      .string()
      .regex(/^\d+$/)
      .transform(Number)
      .pipe(z.int().min(1).max(65535)),
    DB_NAME: required.refine((value) => value !== "replace_with_database_name"),
    DB_USER: required.refine(
      (value) =>
        !["root", "replace_with_application_user"].includes(
          value.toLowerCase(),
        ),
    ),
    DB_PASSWORD: z.string().regex(/\S/),
  })
  .refine(
    ({ DB_HOST, DB_PORT }) =>
      DB_PORT !== 3306 ||
      !["127.0.0.1", "localhost", "::1"].includes(DB_HOST.toLowerCase()),
    { path: ["DB_PORT"] },
  );

function readConfig<T>(schema: z.ZodType<T>, source: NodeJS.ProcessEnv) {
  const result = schema.safeParse(source);
  if (!result.success) {
    const keys = new Set(result.error.issues.map((issue) => issue.path[0]));
    throw new Error(
      `Invalid or missing environment variables: ${[...keys].join(", ")}`,
    );
  }
  return result.data;
}

export const env = readConfig(environmentSchema, process.env);

export function readDatabaseConfig(source: NodeJS.ProcessEnv = process.env) {
  return readConfig(databaseSchema, source);
}

// Trust only explicitly configured ingress addresses, never a blanket proxy hop count.
const proxy = z.string().refine((value) => {
  const [address, prefix, extra] = value.split("/");
  if (!address || extra !== undefined) return false;
  const family = isIP(address);
  if (!family) return false;
  if (prefix === undefined) return true;
  return (
    /^\d{1,3}$/.test(prefix) &&
    Number(prefix) > 0 &&
    Number(prefix) <= (family === 4 ? 32 : 128)
  );
});

const authSchema = z.object({
  SESSION_SECRET: z.string().min(32).regex(/\S/),
  TRUST_PROXY: z
    .string()
    .default("")
    .transform((value) =>
      value
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean),
    )
    .pipe(proxy.array()),
});

export function readAuthConfig(source: NodeJS.ProcessEnv = process.env) {
  return readConfig(authSchema, source);
}
