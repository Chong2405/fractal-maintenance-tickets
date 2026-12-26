import type { ErrorRequestHandler, RequestHandler } from "express";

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
