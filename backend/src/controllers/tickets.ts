import type { RequestHandler } from "express";
import { z } from "zod";
import { HttpError } from "../middleware/http-error.ts";
import type { ticketService } from "../services/tickets.ts";
import { status } from "../types/tickets.ts";

function text(min: number, max: number) {
  return z
    .string()
    .regex(/\S/)
    .refine((value) => {
      const count = Array.from(value).length;
      return count >= min && count <= max;
    });
}
const body = z.strictObject({
  title: text(3, 150),
  assetCode: text(1, 100),
  description: text(10, 2000),
});
const identifier = z
  .string()
  .regex(/^[1-9]\d{0,9}$/)
  .transform(Number)
  .pipe(z.int().max(2147483647));
const instant = z.iso
  .datetime()
  .regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/);
const query = z.strictObject({
  status: status.optional(),
  createdFrom: instant.optional(),
  createdBefore: instant.optional(),
});
const assignment = z.strictObject({
  operatorId: z.int().min(1).max(2147483647),
});
const transition = z.discriminatedUnion("targetStatus", [
  z.strictObject({
    targetStatus: z.literal("IN_PROGRESS"),
    comment: text(1, 1000).optional(),
  }),
  z.strictObject({
    targetStatus: z.literal("RESOLVED"),
    diagnosis: text(5, 2000),
  }),
]);
const comment = z.strictObject({ comment: text(1, 1000) });
function ticketId(value: unknown) {
  const result = identifier.safeParse(value);
  if (!result.success) throw new HttpError(400, "Invalid ticket ID");
  return result.data;
}

// Normalize only for comparison. Date would lose microseconds.
function sortable(utc: string) {
  return utc.slice(0, 19) + utc.slice(20, -1).padEnd(6, "0");
}

export function ticketControllers(service: ReturnType<typeof ticketService>) {
  const create: RequestHandler = async (req, res) => {
    const fields = body.safeParse(req.body);
    if (!fields.success) throw new HttpError(422, "Invalid request");
    res.status(201).json(await service.create(res.locals.user!, fields.data));
  };
  const detail: RequestHandler = async (req, res) => {
    const id = identifier.safeParse(req.params.ticketId);
    if (!id.success) throw new HttpError(400, "Invalid ticket ID");
    res.json(await service.detail(res.locals.user!, id.data));
  };
  const list: RequestHandler = async (req, res) => {
    const filters = query.safeParse(req.query);
    if (!filters.success) throw new HttpError(400, "Invalid query parameters");
    const { status, createdFrom, createdBefore } = filters.data;
    if (
      createdFrom &&
      createdBefore &&
      sortable(createdFrom) >= sortable(createdBefore)
    )
      throw new HttpError(400, "createdFrom must precede createdBefore");
    res.json(
      await service.list(res.locals.user!, {
        ...(status && { status }),
        ...(createdFrom && { createdFrom }),
        ...(createdBefore && { createdBefore }),
      }),
    );
  };
  const operators: RequestHandler = async (_req, res) =>
    res.json(await service.operators());
  const assign: RequestHandler = async (req, res) => {
    const id = identifier.safeParse(req.params.ticketId);
    if (!id.success) throw new HttpError(400, "Invalid ticket ID");
    const fields = assignment.safeParse(req.body);
    if (!fields.success) throw new HttpError(422, "Invalid request");
    res.json(
      await service.assign(res.locals.user!, id.data, fields.data.operatorId),
    );
  };
  const history: RequestHandler = async (req, res) => {
    res.json(
      await service.history(res.locals.user!, ticketId(req.params.ticketId)),
    );
  };
  const changeStatus: RequestHandler = async (req, res) => {
    const id = ticketId(req.params.ticketId);
    const parsed = transition.safeParse(req.body);
    if (!parsed.success) throw new HttpError(422, "Invalid request");
    const input =
      parsed.data.targetStatus === "IN_PROGRESS"
        ? {
            targetStatus: "IN_PROGRESS" as const,
            ...(parsed.data.comment !== undefined
              ? { comment: parsed.data.comment }
              : {}),
          }
        : parsed.data;
    res.json(await service.transition(res.locals.user!, id, input));
  };
  const addComment: RequestHandler = async (req, res) => {
    const id = ticketId(req.params.ticketId);
    const parsed = comment.safeParse(req.body);
    if (!parsed.success) throw new HttpError(422, "Invalid request");
    res
      .status(201)
      .json(await service.comment(res.locals.user!, id, parsed.data.comment));
  };
  const notifications: RequestHandler = async (_req, res) => {
    res.json(await service.notifications(res.locals.user!));
  };
  return {
    create,
    detail,
    list,
    operators,
    assign,
    history,
    changeStatus,
    addComment,
    notifications,
  };
}
