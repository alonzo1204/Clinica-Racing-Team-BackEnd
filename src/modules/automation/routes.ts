import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { success } from "../../shared/http/response.js";
import { validate } from "../../shared/validation/request.js";
import type { Store } from "../identity/store.js";
import {
  cancelJob,
  configure,
  jobDetail,
  listCommands,
  listDefinitions,
  listIncidents,
  listJobs,
  pause,
  requestRun,
  retryJob,
  upcoming,
} from "./service.js";
import {
  code,
  configuration,
  incidentQuery,
  jobCommand,
  jobQuery,
  pauseCommand,
  runCommand,
} from "./schema.js";
const byCode = z.strictObject({ code });
const byId = z.strictObject({ id: z.uuid() });
export function adminAutomation(
  store: Store,
  permit: (key: string) => RequestHandler,
  label: RequestHandler,
) {
  const r = Router(),
    root = "/automation",
    read = permit("automation.read"),
    manage = permit("automation.manage");
  r.get(root, label, read, async (_req, res) =>
    success(res, { items: await listDefinitions(store) }),
  );
  r.get(root + "/schedule", label, read, async (_req, res) =>
    success(res, { items: await upcoming(store) }),
  );
  for (const failures of [false, true]) {
    r.get(
      root + (failures ? "/failures" : "/jobs"),
      label,
      read,
      validate(z.object({ query: jobQuery })),
      async (_req, res) => {
        const q = res.locals.input.query;
        success(res, {
          page: q.page,
          pageSize: q.pageSize,
          items: await listJobs(store, q, failures),
        });
      },
    );
  }
  r.get(
    root + "/jobs/:id",
    label,
    read,
    validate(z.object({ params: byId })),
    async (_req, res) =>
      success(res, await jobDetail(store, res.locals.input.params.id)),
  );
  r.get(
    root + "/incidents",
    label,
    read,
    validate(z.object({ query: incidentQuery })),
    async (_req, res) => {
      const q = res.locals.input.query;
      success(res, {
        page: q.page,
        pageSize: q.pageSize,
        items: await listIncidents(store, q),
      });
    },
  );
  r.get(
    root + "/:code/history",
    label,
    read,
    validate(z.object({ params: byCode })),
    async (_req, res) =>
      success(res, {
        items: await listCommands(store, res.locals.input.params.code),
      }),
  );
  r.patch(
    root + "/:code",
    label,
    manage,
    validate(z.object({ params: byCode, body: configuration })),
    async (_req, res) =>
      success(
        res,
        await configure(
          store,
          res.locals.actor,
          res.locals.requestId,
          res.locals.input.params.code,
          res.locals.input.body,
        ),
      ),
  );
  for (const action of ["pause", "resume"] as const) {
    r.post(
      root + "/:code/" + action,
      label,
      manage,
      validate(z.object({ params: byCode, body: pauseCommand })),
      async (_req, res) =>
        success(
          res,
          await pause(
            store,
            res.locals.actor,
            res.locals.requestId,
            res.locals.input.params.code,
            res.locals.input.body,
            action === "resume",
          ),
        ),
    );
  }
  r.post(
    root + "/:code/run",
    label,
    manage,
    validate(z.object({ params: byCode, body: runCommand })),
    async (_req, res) =>
      success(
        res.status(201),
        await requestRun(
          store,
          res.locals.actor,
          res.locals.requestId,
          res.locals.input.params.code,
          res.locals.input.body,
        ),
      ),
  );
  r.post(
    root + "/jobs/:id/retry",
    label,
    manage,
    validate(z.object({ params: byId, body: jobCommand })),
    async (_req, res) =>
      success(
        res.status(201),
        await retryJob(
          store,
          res.locals.actor,
          res.locals.requestId,
          res.locals.input.params.id,
          res.locals.input.body,
        ),
      ),
  );
  r.post(
    root + "/jobs/:id/cancel",
    label,
    manage,
    validate(z.object({ params: byId, body: jobCommand })),
    async (_req, res) =>
      success(
        res,
        await cancelJob(
          store,
          res.locals.actor,
          res.locals.requestId,
          res.locals.input.params.id,
          res.locals.input.body,
        ),
      ),
  );
  return r;
}
