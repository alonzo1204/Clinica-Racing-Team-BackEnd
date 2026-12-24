import { Router } from "express";
import { z } from "zod";
import { success } from "../../shared/http/response.js";
import { validate } from "../../shared/validation/request.js";
import { checkReady, type Probe } from "./health.service.js";
export function healthRoutes(probe: Probe, automation?: Probe) {
  const router = Router();
  const empty = z.strictObject({});
  for (const [path, status] of [
    ["/", "ok"],
    ["/live", "live"],
    ["/ready", "ready"],
    ["/automation", "running"],
  ] as const) {
    if (status === "running" && !automation) continue;
    router.get(
      path,
      (_req, res, next) => {
        res.locals.route = "/health" + path;
        next();
      },
      validate(z.object({ body: z.undefined(), params: empty, query: empty })),
      async (_req, res) => {
        res.setHeader("Cache-Control", "no-store");
        if (status === "ready") await checkReady(probe);
        if (status === "running") await checkReady(automation!);
        success(res, { status });
      },
    );
  }
  return router;
}
