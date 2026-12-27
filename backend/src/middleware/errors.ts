import { DatabaseError } from "../repositories/database.ts";
import type { ErrorRequestHandler, RequestHandler } from "express";
import { HttpError } from "./http-error.ts";

const messages: Record<DatabaseError["code"], string> = {
  ACTOR_NOT_FOUND: "Authentication required",
  FORBIDDEN_ROLE: "Access denied",
  TICKET_NOT_FOUND: "Ticket not found",
  TICKET_INACCESSIBLE: "Ticket not found",
  INVALID_OPERATOR: "Select an existing operator",
  TICKET_RESOLVED: "Ticket is already resolved",
  TICKET_UNASSIGNED: "Assign an operator before starting work",
  NOT_CURRENT_ASSIGNEE: "Access denied",
  INVALID_TRANSITION: "Invalid status transition",
  INVALID_INPUT: "Invalid request",
  INVALID_DIAGNOSIS:
    "Diagnosis must contain 5 to 2000 characters and cannot be blank",
  DATABASE_FAILURE: "Internal server error",
};

export const notFound: RequestHandler = (_request, response) => {
  response.status(404).json({ error: "Route not found" });
};

export const handleError: ErrorRequestHandler = (
  error: unknown,
  _request,
  response,
  next,
) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  if (error instanceof DatabaseError) {
    response.status(error.httpStatus).json({ error: messages[error.code] });
    return;
  }

  if (error instanceof HttpError) {
    response.status(error.status).json({ error: error.message });
    return;
  }

  if (
    error instanceof Error &&
    "status" in error &&
    typeof error.status === "number" &&
    error.status >= 400 &&
    error.status < 500
  ) {
    const malformed = "type" in error && error.type === "entity.parse.failed";
    response
      .status(error.status)
      .json({ error: malformed ? "Malformed JSON" : "Invalid request" });
    return;
  }

  response.status(500).json({ error: "Internal server error" });
};
