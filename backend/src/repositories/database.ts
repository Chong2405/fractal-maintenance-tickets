import { z } from "zod";

export type Parameter = number | string | null;

// Pool.execute automatically returns the connection on success or failure.
export interface Database {
  execute(sql: string, values: Parameter[]): Promise<[unknown, unknown]>;
}

const failures = {
  51001: ["ACTOR_NOT_FOUND", 401],
  51002: ["FORBIDDEN_ROLE", 403],
  51003: ["TICKET_NOT_FOUND", 404],
  51004: ["TICKET_INACCESSIBLE", 404],
  51005: ["INVALID_OPERATOR", 422],
  51006: ["TICKET_RESOLVED", 409],
  51007: ["TICKET_UNASSIGNED", 409],
  51008: ["NOT_CURRENT_ASSIGNEE", 403],
  51009: ["INVALID_TRANSITION", 409],
  51010: ["INVALID_INPUT", 422],
  51011: ["INVALID_DIAGNOSIS", 422],
} as const;

export type BusinessFailure = (typeof failures)[keyof typeof failures];
export class DatabaseError extends Error {
  readonly code: BusinessFailure[0] | "DATABASE_FAILURE";
  readonly httpStatus: number;

  constructor(failure?: BusinessFailure) {
    super(
      failure ? "Database operation rejected" : "Database operation failed",
    );
    this.code = failure?.[0] ?? "DATABASE_FAILURE";
    this.httpStatus = failure?.[1] ?? 500;
  }
}

function isBusinessNumber(value: unknown): value is keyof typeof failures {
  return typeof value === "number" && Object.hasOwn(failures, value);
}

export function translateDatabaseError(error: unknown): DatabaseError {
  if (
    error &&
    typeof error === "object" &&
    "errno" in error &&
    isBusinessNumber(error.errno)
  ) {
    return new DatabaseError(failures[error.errno]);
  }
  return new DatabaseError();
}

export async function execute<T>(
  db: Database,
  sql: string,
  params: Parameter[],
  schema: z.ZodType<T>,
): Promise<T> {
  let result: unknown;
  try {
    [result] = await db.execute(sql, params);
  } catch (error) {
    throw translateDatabaseError(error);
  }
  const parsed = schema.safeParse(result);
  if (!parsed.success) throw new DatabaseError();
  return parsed.data;
}

export const id = z.int().positive().max(2147483647);
export const historyId = z
  .string()
  .regex(/^[1-9]\d{0,18}$/)
  .refine((value) => value.length < 19 || value <= "9223372036854775807");

// DATETIME(6) is stored in UTC. A JS Date would discard the last three digits.
export const timestamp = z
  .string()
  .transform((value) => value.replace(" ", "T") + "Z")
  .pipe(z.iso.datetime({ precision: 6 }));
