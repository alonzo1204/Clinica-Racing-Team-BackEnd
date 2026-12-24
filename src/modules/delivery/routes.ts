import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { NotFoundError } from "../../shared/errors/http.js";
import { success } from "../../shared/http/response.js";
import { validate } from "../../shared/validation/request.js";
import type { Store } from "../identity/store.js";
import { channel, proof } from "../identity/schema.js";
import type { CustomerIdentity } from "../purchases/identity.js";
import {
  changeAccess,
  exchange,
  participation,
  requestRecovery,
} from "./access.js";
import { retry } from "./processor.js";
import { background } from "../../shared/background.js";
const params = z.strictObject({ id: z.uuid() });
const page = z.strictObject({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
const recovery = z.strictObject({ code: z.uuid(), channel });
const body = (schema: z.ZodType) => validate(z.object({ body: schema }));
export function privateRoutes(
  auth: CustomerIdentity,
  limited: RequestHandler,
  reads: RequestHandler,
) {
  const r = Router();
  r.post("/access/request", limited, body(recovery), async (req, res) => {
    const { body: input } = res.locals.input;
    const [ip, requestId] = [req.ip ?? "unknown", res.locals.requestId];
    success(res.status(202), { accepted: true });
    background(() => requestRecovery(auth, input, ip, requestId));
  });
  r.post(
    "/access/exchange",
    limited,
    body(recovery.extend({ proof })),
    async (req, res) => {
      success(
        res,
        await exchange(
          auth,
          res.locals.input.body,
          req.ip ?? "unknown",
          res.locals.requestId,
        ),
      );
    },
  );
  r.get(
    "/purchases/:id/tickets",
    reads,
    validate(z.object({ params, query: page })),
    async (req, res) => {
      const {
        params: { id },
        query: q,
      } = res.locals.input;
      success(
        res,
        await participation(
          auth,
          id,
          req.get("Authorization"),
          q.page,
          q.pageSize,
        ),
      );
    },
  );
  for (const resend of [true, false]) {
    r.post(
      "/purchases/:id/" + (resend ? "resend" : "revoke-access"),
      limited,
      validate(
        z.object({
          params,
          body: resend
            ? z.strictObject({ idempotencyKey: z.uuid() })
            : z.strictObject({}),
        }),
      ),
      async (req, res) => {
        await changeAccess(
          auth,
          res.locals.input.params.id,
          req.get("Authorization"),
          res.locals.requestId,
          res.locals.input.body.idempotencyKey,
        );
        success(res.status(202), { accepted: true });
      },
    );
  }
  return r;
}
const filters = page.extend({
  status: z
    .enum([
      "PENDING",
      "SENDING",
      "TEMPORARY",
      "PERMANENT",
      "DISABLED",
      "UNCERTAIN",
      "SENT",
    ])
    .optional(),
  eventId: z.uuid().optional(),
  channel: z.enum(["EMAIL", "SMS"]).optional(),
});
const fields =
  "n.id,n.purchase_id,d.event_id,n.kind,n.channel,n.status,n.template_version,n.attempts,n.next_attempt_at,n.sent_at,n.created_at,n.version";
export function adminDelivery(
  store: Store,
  permit: (key: string) => RequestHandler,
  label: RequestHandler,
) {
  const r = Router(),
    read = permit("delivery.read");
  r.use("/deliveries", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    next();
  });
  for (const summary of [true, false]) {
    r.get(
      "/deliveries" + (summary ? "/summary" : ""),
      label,
      read,
      validate(z.object({ query: filters })),
      async (_, res) => {
        const q = res.locals.input.query;
        const rows = await store.rows(
          `SELECT ${summary ? "n.status,count(*)::int AS count" : fields} FROM notification_deliveries n JOIN domain_events d ON d.id=n.domain_event_id
WHERE ($1::uuid IS NULL OR d.event_id=$1) AND ($2::text IS NULL OR n.status=$2) AND ($3::text IS NULL OR n.channel=$3)
${summary ? "GROUP BY n.status ORDER BY n.status" : "ORDER BY n.created_at DESC,n.id LIMIT $4 OFFSET $5"}`,
          q.eventId ?? null,
          q.status ?? null,
          q.channel ?? null,
          ...(summary ? [] : [q.pageSize, (q.page - 1) * q.pageSize]),
        );
        success(
          res,
          summary
            ? { items: rows }
            : { items: rows, page: q.page, pageSize: q.pageSize },
        );
      },
    );
  }
  r.get(
    "/deliveries/:id",
    label,
    read,
    validate(z.object({ params })),
    async (_, res) => {
      const row = await store.one(
        `SELECT ${fields},coalesce((SELECT jsonb_agg(jsonb_build_object('ordinal',ordinal,'startedAt',started_at,'finishedAt',finished_at,'outcome',outcome) ORDER BY ordinal) FROM notification_attempts a WHERE a.delivery_id=n.id),'[]') history FROM notification_deliveries n JOIN domain_events d ON d.id=n.domain_event_id WHERE n.id=$1`,
        res.locals.input.params.id,
      );
      if (!row) throw new NotFoundError();
      success(res, row);
    },
  );
  r.post(
    "/deliveries/:id/retry",
    label,
    permit("delivery.manage"),
    validate(
      z.object({
        params,
        body: z.strictObject({ version: z.int().positive() }),
      }),
    ),
    async (_, res) => {
      success(
        res,
        await retry(
          store,
          res.locals.actor,
          res.locals.input.params.id,
          res.locals.input.body.version,
          res.locals.requestId,
        ),
      );
    },
  );
  return r;
}
