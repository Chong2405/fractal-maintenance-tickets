import { z } from "zod";
import type { CreateTicket, Transition } from "../types/tickets.ts";
import { execute, id, historyId, type Database } from "./database.ts";

// Each procedure commits its own transaction and SELECTs exactly one row.
// mysql2 returns the result set and a final OK packet, separately from field metadata.
function result<T>(row: z.ZodType<T>) {
  return z
    .tuple([z.tuple([row]), z.object({ fieldCount: z.literal(0) })])
    .transform(([[value]]) => value);
}
const ticketResult = result(
  z
    .strictObject({ ticket_id: id })
    .transform((row) => ({ ticketId: row.ticket_id })),
);
const assignmentResult = result(
  z
    .strictObject({ ticket_id: id, changed: z.literal([0, 1]) })
    .transform((row) => ({
      ticketId: row.ticket_id,
      changed: row.changed === 1,
    })),
);
const commentResult = result(
  z
    .strictObject({ history_id: historyId })
    .transform((row) => ({ historyId: row.history_id })),
);

export function ticketProcedures(db: Database) {
  return {
    create(actorId: number, input: CreateTicket) {
      return execute(
        db,
        "CALL sp_create_ticket(?, ?, ?, ?)",
        [actorId, input.title, input.assetCode, input.description],
        ticketResult,
      );
    },
    assign(actorId: number, ticketId: number, operatorId: number) {
      return execute(
        db,
        "CALL sp_assign_ticket(?, ?, ?)",
        [actorId, ticketId, operatorId],
        assignmentResult,
      );
    },
    transition(actorId: number, ticketId: number, input: Transition) {
      return execute(
        db,
        "CALL sp_transition_ticket(?, ?, ?, ?, ?)",
        [
          actorId,
          ticketId,
          input.targetStatus,
          input.targetStatus === "IN_PROGRESS" ? (input.comment ?? null) : null,
          input.targetStatus === "RESOLVED" ? input.diagnosis : null,
        ],
        ticketResult,
      );
    },
    addComment(actorId: number, ticketId: number, comment: string) {
      return execute(
        db,
        "CALL sp_add_ticket_comment(?, ?, ?)",
        [actorId, ticketId, comment],
        commentResult,
      );
    },
  };
}
