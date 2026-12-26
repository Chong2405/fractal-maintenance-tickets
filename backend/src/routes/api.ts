import { Router } from "express";
import { getHealth } from "../controllers/health.ts";

export const api = Router();
api.get("/health", getHealth);
