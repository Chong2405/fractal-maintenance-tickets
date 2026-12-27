import { z } from "zod";
import {
  eventType,
  role,
  status,
  type Actor,
  type HistoryEvent,
  type NotificationEvent,
} from "../types/tickets.ts";
import {
  execute,
  historyId,
  id,
  timestamp,
  type Database,
} from "./database.ts";
import { operator, visibility } from "./tickets.ts";

const eventRow = z.object({
  id: historyId,
  ticket_id: id,
  actor_id: id,
  actor_name: z.string(),
  actor_role: role,
  event_type: eventType,
  previous_status: status.nullable(),
  new_status: status.nullable(),
  previous_assignee_id: id.nullable(),
  previous_name: z.string().nullable(),
  new_assignee_id: id.nullable(),
  new_name: z.string().nullable(),
  comment_text: z.string().nullable(),
  diagnosis: z.string().nullable(),
  occurred_at: timestamp,
});
type EventRow = z.infer<typeof eventRow>;

function mapEvent(row: EventRow): HistoryEvent {
  return {
    id: row.id,
    ticketId: row.ticket_id,
    actor: {
      id: row.actor_id,
      displayName: row.actor_name,
      role: row.actor_role,
    },
    eventType: row.event_type,
    previousStatus: row.previous_status,
    newStatus: row.new_status,
    previousAssignee: operator(row.previous_assignee_id, row.previous_name),
    newAssignee: operator(row.new_assignee_id, row.new_name),
    comment: row.comment_text,
    diagnosis: row.diagnosis,
    occurredAt: row.occurred_at,
  };
}

const selectEvent = `SELECT h.id, h.ticket_id, h.actor_id, u.display_name AS actor_name,
    u.role AS actor_role, h.event_type, h.previous_status, h.new_status,
    h.previous_assignee_id, p.display_name AS previous_name,
    h.new_assignee_id, n.display_name AS new_name,
    h.comment_text, h.diagnosis, h.occurred_at
  FROM ticket_history h
  JOIN tickets t ON t.id = h.ticket_id
  JOIN users u ON u.id = h.actor_id
  LEFT JOIN users p ON p.id = h.previous_assignee_id AND p.role = 'OPERATOR'
  LEFT JOIN users n ON n.id = h.new_assignee_id AND n.role = 'OPERATOR'`;

const notificationRow = eventRow.extend({
  event_type: z.enum(["STATUS_CHANGED", "ASSIGNED", "REASSIGNED"]),
});

export function historyRepository(db: Database) {
  return {
    async list(actor: Actor, ticketId: number): Promise<HistoryEvent[] | null> {
      const scope = visibility(actor);
      const rows = await execute(
        db,
        `${selectEvent}
        WHERE h.ticket_id = ? AND ${scope.condition}
        ORDER BY h.occurred_at ASC, h.id ASC`,
        [ticketId, ...scope.params],
        eventRow.array(),
      );
      // Every committed ticket has a CREATED event. No visible rows means protected 404.
      return rows.length ? rows.map(mapEvent) : null;
    },
    async findById(
      actor: Actor,
      ticketId: number,
      eventId: string,
    ): Promise<HistoryEvent | null> {
      const scope = visibility(actor);
      const [row] = await execute(
        db,
        `${selectEvent}
        WHERE h.ticket_id = ? AND h.id = CAST(? AS SIGNED) AND ${scope.condition}`,
        [ticketId, eventId, ...scope.params],
        eventRow.array().max(1),
      );
      return row ? mapEvent(row) : null;
    },
    async notifications(actor: Actor): Promise<NotificationEvent[]> {
      const eligible =
        actor.role === "OPERATOR"
          ? "h.event_type IN ('ASSIGNED', 'REASSIGNED') AND h.new_assignee_id = ?"
          : "h.event_type = 'STATUS_CHANGED' AND t.reporter_id = ?";
      const rows = await execute(
        db,
        `${selectEvent}
        WHERE h.actor_id <> ? AND ${eligible}
        ORDER BY h.occurred_at DESC, h.id DESC LIMIT 20`,
        [actor.id, actor.id],
        notificationRow.array().max(20),
      );
      return rows.map((row) => ({
        ...mapEvent(row),
        eventType: row.event_type,
      }));
    },
  };
}
