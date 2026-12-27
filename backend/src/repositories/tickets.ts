import { z } from "zod";
import {
  status,
  type Actor,
  type Operator,
  type Ticket,
  type TicketFilters,
} from "../types/tickets.ts";
import {
  DatabaseError,
  execute,
  id,
  timestamp,
  type Database,
  type Parameter,
} from "./database.ts";

// Only the service's authenticated actor supplies these parameters.
export function visibility(actor: Actor) {
  return actor.role === "OPERATOR"
    ? { condition: "TRUE", params: [] }
    : { condition: "t.reporter_id = ?", params: [actor.id] };
}

export function operator(
  operatorId: number | null,
  name: string | null,
): Operator | null {
  if (operatorId === null && name === null) return null;
  if (operatorId === null || name === null) throw new DatabaseError();
  return { id: operatorId, displayName: name, role: "OPERATOR" };
}

const ticketRow = z.object({
  id,
  reporter_id: id,
  reporter_name: z.string(),
  assignee_id: id.nullable(),
  assignee_name: z.string().nullable(),
  title: z.string(),
  asset_code: z.string(),
  description: z.string(),
  status,
  created_at: timestamp,
});
type TicketRow = z.infer<typeof ticketRow>;

function mapTicket(row: TicketRow): Ticket {
  return {
    id: row.id,
    title: row.title,
    assetCode: row.asset_code,
    description: row.description,
    reporter: {
      id: row.reporter_id,
      displayName: row.reporter_name,
      role: "REPORTER",
    },
    assignee: operator(row.assignee_id, row.assignee_name),
    status: row.status,
    createdAt: row.created_at,
  };
}

const selectTicket = `SELECT t.id, t.title, t.asset_code, t.description, t.status, t.created_at,
    t.reporter_id, r.display_name AS reporter_name, t.assignee_id, a.display_name AS assignee_name
  FROM tickets t
  JOIN users r ON r.id = t.reporter_id AND r.role = 'REPORTER'
  LEFT JOIN users a ON a.id = t.assignee_id AND a.role = 'OPERATOR'`;

// The service validates UTC input. Bind as DATETIME text to retain microseconds.
function sqlInstant(utc: string) {
  return utc.replace("T", " ").replace(/Z$/, "");
}

export function ticketRepository(db: Database) {
  return {
    async findById(actor: Actor, ticketId: number): Promise<Ticket | null> {
      const scope = visibility(actor);
      const [row] = await execute(
        db,
        `${selectTicket} WHERE t.id = ? AND ${scope.condition}`,
        [ticketId, ...scope.params],
        ticketRow.array().max(1),
      );
      return row ? mapTicket(row) : null;
    },
    async list(actor: Actor, filters: TicketFilters = {}): Promise<Ticket[]> {
      const scope = visibility(actor);
      const where = [scope.condition];
      const params: Parameter[] = [...scope.params];
      if (filters.status !== undefined) {
        where.push("t.status = ?");
        params.push(filters.status);
      }
      if (filters.createdFrom !== undefined) {
        where.push("t.created_at >= ?");
        params.push(sqlInstant(filters.createdFrom));
      }
      if (filters.createdBefore !== undefined) {
        where.push("t.created_at < ?");
        params.push(sqlInstant(filters.createdBefore));
      }
      const rows = await execute(
        db,
        `${selectTicket} WHERE ${where.join(" AND ")}
        ORDER BY t.created_at DESC, t.id DESC`,
        params,
        ticketRow.array(),
      );
      return rows.map(mapTicket);
    },
  };
}
