import { HttpError } from "../middleware/http-error.ts";
import { DatabaseError, type Database } from "../repositories/database.ts";
import { ticketProcedures } from "../repositories/procedures.ts";
import { ticketRepository } from "../repositories/tickets.ts";
import type { Actor, CreateTicket } from "../types/tickets.ts";
import { userRepository } from "../repositories/users.ts";

export function ticketService(db: Database) {
  const tickets = ticketRepository(db);
  const procedures = ticketProcedures(db);
  return {
    list: tickets.list,
    operators() {
      return userRepository(db).listOperators();
    },
    async assign(actor: Actor, id: number, operatorId: number) {
      const result = await procedures.assign(actor.id, id, operatorId);
      const ticket = await tickets.findById(actor, result.ticketId);
      if (!ticket) throw new DatabaseError();
      return { changed: result.changed, ticket };
    },
    async detail(actor: Actor, id: number) {
      const ticket = await tickets.findById(actor, id);
      if (!ticket) throw new HttpError(404, "Ticket not found");
      return ticket;
    },
    async create(actor: Actor, input: CreateTicket) {
      const { ticketId } = await procedures.create(actor.id, input);
      // The procedure already committed. Never replay it on a read failure.
      const ticket = await tickets.findById(actor, ticketId);
      if (!ticket) throw new DatabaseError();
      return ticket;
    },
  };
}
