import { z } from "zod";
import {
  role,
  type AuthenticationRecord,
  type Operator,
  type User,
} from "../types/tickets.ts";
import { execute, id, type Database } from "./database.ts";

const userRow = z.object({ id, display_name: z.string(), role });
type UserRow = z.infer<typeof userRow>;
const authRow = userRow.extend({ password_hash: z.string().min(1) });
const operatorRow = userRow.extend({ role: z.literal("OPERATOR") });

function publicUser(row: UserRow): User {
  return { id: row.id, displayName: row.display_name, role: row.role };
}

export function userRepository(db: Database) {
  return {
    async findForAuthentication(
      email: string,
    ): Promise<AuthenticationRecord | null> {
      const [row] = await execute(
        db,
        "SELECT id, display_name, role, password_hash FROM users WHERE email = ?",
        [email],
        authRow.array().max(1),
      );
      return row
        ? { user: publicUser(row), passwordHash: row.password_hash }
        : null;
    },
    async findById(userId: number): Promise<User | null> {
      const [row] = await execute(
        db,
        "SELECT id, display_name, role FROM users WHERE id = ?",
        [userId],
        userRow.array().max(1),
      );
      return row ? publicUser(row) : null;
    },
    async listOperators(): Promise<Operator[]> {
      const rows = await execute(
        db,
        "SELECT id, display_name, role FROM users WHERE role = 'OPERATOR' ORDER BY display_name, id",
        [],
        operatorRow.array(),
      );
      return rows.map((row) => ({
        id: row.id,
        displayName: row.display_name,
        role: row.role,
      }));
    },
  };
}
