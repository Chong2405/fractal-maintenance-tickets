import { z } from "zod";

export const role = z.enum(["REPORTER", "OPERATOR"]);
export const status = z.enum(["PENDING", "IN_PROGRESS", "RESOLVED"]);
export const eventType = z.enum([
  "CREATED",
  "ASSIGNED",
  "REASSIGNED",
  "STATUS_CHANGED",
  "COMMENTED",
]);

export type Role = z.infer<typeof role>;
export type Status = z.infer<typeof status>;
export type EventType = z.infer<typeof eventType>;
export type Actor = { id: number; role: Role };
export type User = Actor & { displayName: string };
export type Operator = User & { role: "OPERATOR" };
export type Reporter = User & { role: "REPORTER" };
export type AuthenticationRecord = { user: User; passwordHash: string };
export type CreateTicket = {
  title: string;
  assetCode: string;
  description: string;
};
export type Transition =
  | { targetStatus: "IN_PROGRESS"; comment?: string }
  | { targetStatus: "RESOLVED"; diagnosis: string };
export type TicketFilters = {
  status?: Status;
  createdFrom?: string;
  createdBefore?: string;
};
export type Ticket = CreateTicket & {
  id: number;
  reporter: Reporter;
  assignee: Operator | null;
  status: Status;
  createdAt: string;
};
export type HistoryEvent = {
  id: string;
  ticketId: number;
  actor: User;
  eventType: EventType;
  previousStatus: Status | null;
  newStatus: Status | null;
  previousAssignee: Operator | null;
  newAssignee: Operator | null;
  comment: string | null;
  diagnosis: string | null;
  occurredAt: string;
};
export type NotificationEvent = HistoryEvent & {
  eventType: "STATUS_CHANGED" | "ASSIGNED" | "REASSIGNED";
};
