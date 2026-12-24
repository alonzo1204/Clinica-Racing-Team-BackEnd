import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { success } from "../../shared/http/response.js";
import { validate } from "../../shared/validation/request.js";
import { NotFoundError } from "../../shared/errors/http.js";
import type { Store } from "../identity/store.js";
import { authorize } from "../identity/accounts.js";
import { providerHealth, type HealthOptions } from "./health.js";
import { incidentDetail, transition } from "./incidents.js";
import { metrics, overview, processes } from "./metrics.js";
import {
  assess,
  domainPermission,
  recoverTarget,
  recoveryFields,
} from "./recovery.js";
import {
  alertQuery,
  incidentCommand,
  recoveryCommand,
  recoveryQuery,
  target,
} from "./schema.js";
const byId = z.strictObject({ id: z.uuid() });
// Destinations leave the API masked.
const alertFields = `id,incident_id AS "incidentId",recovery_id AS "recoveryId",channel,
 '***'||right(chat_id,3) AS destination,event,severity,status,attempts,error_code AS "errorCode",
 next_attempt_at AS "nextAttemptAt",sent_at AS "sentAt",created_at AS "createdAt",version`;
export function adminOperations(
  store: Store,
  permit: (key: string) => RequestHandler,
  label: RequestHandler,
  health: HealthOptions,
) {
  const r = Router(),
    root = "/operations",
    read = permit("automation.read"),
    manage = permit("automation.manage"),
    recovery = permit("operations.recover");
  r.get(root + "/overview", label, read, async (_req, res) =>
    success(res, {
      ...(await overview(store)),
      providers: await providerHealth(store, health),
    }),
  );
  r.get(root + "/metrics", label, read, async (_req, res) =>
    success(res, await metrics(store)),
  );
  r.get(root + "/processes", label, read, async (_req, res) =>
    success(res, { items: await processes(store) }),
  );
  r.get(root + "/providers", label, read, async (_req, res) =>
    success(res, { items: await providerHealth(store, health) }),
  );
  r.get(
    root + "/alerts",
    label,
    read,
    validate(z.object({ query: alertQuery })),
    async (_req, res) => {
      const q = res.locals.input.query;
      success(res, {
        page: q.page,
        pageSize: q.pageSize,
        items: await store.rows(
          `SELECT ${alertFields} FROM alert_deliveries WHERE ($1::text IS NULL OR status=$1)
 AND ($2::uuid IS NULL OR incident_id=$2) ORDER BY created_at DESC,id LIMIT $3 OFFSET $4`,
          q.status ?? null,
          q.incidentId ?? null,
          q.pageSize,
          (q.page - 1) * q.pageSize,
        ),
      });
    },
  );
  r.get(
    root + "/alerts/:id",
    label,
    read,
    validate(z.object({ params: byId })),
    async (_req, res) => {
      const id = res.locals.input.params.id;
      const row = await store.one(
        `SELECT ${alertFields} FROM alert_deliveries WHERE id=$1`,
        id,
      );
      if (!row) throw new NotFoundError();
      success(res, {
        ...row,
        history: await store.rows(
          `SELECT ordinal,outcome,error_code AS "errorCode",started_at AS "startedAt",finished_at AS "finishedAt"
 FROM alert_attempts WHERE delivery_id=$1 ORDER BY ordinal LIMIT 100`,
          id,
        ),
      });
    },
  );
  r.get(
    root + "/incidents/:id",
    label,
    read,
    validate(z.object({ params: byId })),
    async (_req, res) =>
      success(res, await incidentDetail(store, res.locals.input.params.id)),
  );
  for (const [action, to] of [
    ["acknowledge", "ACKNOWLEDGED"],
    ["resolve", "RESOLVED"],
  ] as const)
    r.post(
      root + "/incidents/:id/" + action,
      label,
      manage,
      validate(z.object({ params: byId, body: incidentCommand })),
      async (_req, res) =>
        success(
          res,
          await transition(
            store,
            res.locals.actor,
            res.locals.requestId,
            res.locals.input.params.id,
            to,
            res.locals.input.body,
          ),
        ),
    );
  r.get(
    root + "/recovery/eligibility",
    label,
    recovery,
    validate(z.object({ query: target })),
    async (_req, res) => {
      const q = res.locals.input.query;
      await authorize(
        store,
        res.locals.actor,
        domainPermission[q.targetType as keyof typeof domainPermission],
      );
      success(res, await assess(store, q.targetType, q.targetId));
    },
  );
  r.get(
    root + "/recovery",
    label,
    read,
    validate(z.object({ query: recoveryQuery })),
    async (_req, res) => {
      const q = res.locals.input.query;
      success(res, {
        page: q.page,
        pageSize: q.pageSize,
        items: await store.rows(
          `SELECT ${recoveryFields} FROM recovery_requests WHERE ($1::text IS NULL OR status=$1)
 AND ($2::text IS NULL OR target_type=$2) AND ($3::uuid IS NULL OR target_id=$3) ORDER BY created_at DESC,id LIMIT $4 OFFSET $5`,
          q.status ?? null,
          q.targetType ?? null,
          q.targetId ?? null,
          q.pageSize,
          (q.page - 1) * q.pageSize,
        ),
      });
    },
  );
  r.get(
    root + "/recovery/:id",
    label,
    read,
    validate(z.object({ params: byId })),
    async (_req, res) => {
      const row = await store.one(
        `SELECT ${recoveryFields} FROM recovery_requests WHERE id=$1`,
        res.locals.input.params.id,
      );
      if (!row) throw new NotFoundError();
      success(res, row);
    },
  );
  r.post(
    root + "/recovery",
    label,
    recovery,
    validate(z.object({ body: recoveryCommand })),
    async (_req, res) => {
      const result = await recoverTarget(
        store,
        res.locals.actor,
        res.locals.requestId,
        res.locals.input.body,
      );
      // A rejection is a recorded result, not a transport error.
      success(res.status(result.status === "COMPLETED" ? 201 : 200), result);
    },
  );
  return r;
}
