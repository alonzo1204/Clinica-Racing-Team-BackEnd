import { Router } from "express";
import { healthRoutes } from "../modules/health/health.routes.js";
import type { Probe } from "../modules/health/health.service.js";
export function routes(probe: Probe, automation?: Probe) {
  return Router().use("/health", healthRoutes(probe, automation));
}
