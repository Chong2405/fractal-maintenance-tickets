import express from "express";
import { handleError, notFound } from "./middleware/errors.ts";
import { api } from "./routes/api.ts";

export const app = express();
app.disable("x-powered-by");
app.use(express.json());
app.use("/api", api);
app.use(notFound);
app.use(handleError);
