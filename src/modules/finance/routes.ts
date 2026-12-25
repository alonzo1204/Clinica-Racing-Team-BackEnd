import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { success } from "../../shared/http/response.js";
import { NotFoundError } from "../../shared/errors/http.js";
import { validate } from "../../shared/validation/request.js";
import type { Store } from "../identity/store.js";
import { recordMovement, resolve, voidMovement } from "./movements.js";
import { decide } from "./service.js";
import * as s from "./schema.js";
const params = z.strictObject({ id: z.uuid() });
const summary = `SELECT
(SELECT count(*)::int FROM purchases WHERE event_id=e.id AND status='CONFIRMED') AS "confirmedPurchases",
(SELECT count(*)::int FROM payment_approvals WHERE event_id=e.id) AS "acceptedPayments",
(SELECT coalesce(jsonb_object_agg(currency,total),'{}') FROM (SELECT currency,sum(amount)::text total FROM payment_approvals WHERE event_id=e.id GROUP BY currency) amounts) AS "confirmedAmounts",
(SELECT count(*)::int FROM payment_attempts WHERE event_id=e.id AND status IN ('SUBMITTED','UNDER_REVIEW')) AS "pendingPayments",
(SELECT count(*)::int FROM raffle_tickets WHERE event_id=e.id AND assigned_at IS NOT NULL) AS "assignedTickets",
(SELECT coalesce(sum(units-emitted),0)::int FROM ticket_entitlements WHERE event_id=e.id) AS "pendingLegacyUnits",
(SELECT count(*)::int FROM ticket_entitlements WHERE event_id=e.id AND emitted<units) AS "pendingLegacyRights",
(SELECT count(*)::int FROM payment_movements WHERE status NOT IN ('CONSUMED','VOIDED')) AS "globalUnreconciled",
(SELECT count(*)::int FROM payment_reconciliation_cases WHERE reason='DUPLICATE') AS "globalDuplicates",
(SELECT count(*)::int FROM payment_reconciliation_cases c JOIN purchases p ON p.id=c.purchase_id WHERE p.event_id=e.id AND c.reason='DUPLICATE') AS duplicates,
(SELECT count(*)::int FROM payment_reconciliation_cases c JOIN purchases p ON p.id=c.purchase_id WHERE p.event_id=e.id AND c.status<>'RESOLVED') AS exceptions,
(SELECT count(distinct m.id)::int FROM payment_movements m JOIN payment_reconciliation_cases c ON c.movement_id=m.id JOIN purchases p ON p.id=c.purchase_id WHERE p.event_id=e.id AND m.status NOT IN ('CONSUMED','VOIDED')) AS unreconciled
FROM raffle_events e WHERE e.id=$1`;
export function adminFinance(
  store: Store,
  permit: (key: string) => RequestHandler,
  label: RequestHandler,
  toleranceSeconds = 0,
) {
  const r = Router(),
    read = permit("finance.read"),
    reconcile = permit("payment.reconcile");
  r.post(
    "/payment-movements",
    label,
    permit("payment.verify"),
    validate(z.object({ body: s.movement })),
    async (_, res) => {
      success(
        res,
        await recordMovement(
          store,
          res.locals.actor,
          res.locals.requestId,
          res.locals.input.body,
        ),
      );
    },
  );
  r.post(
    "/payment-movements/:id/void",
    label,
    permit("payment.void"),
    validate(z.object({ params, body: s.voiding })),
    async (_, res) => {
      success(
        res,
        await voidMovement(
          store,
          res.locals.actor,
          res.locals.requestId,
          res.locals.input.params.id,
          res.locals.input.body,
        ),
      );
    },
  );
  for (const approve of [true, false]) {
    r.post(
      approve ? "/payments/approve" : "/payments/reconcile",
      label,
      approve ? permit("payment.approve") : reconcile,
      validate(z.object({ body: s.decision })),
      async (_, res) => {
        success(
          res,
          await decide(
            store,
            { actor: res.locals.actor, toleranceSeconds },
            res.locals.requestId,
            res.locals.input.body,
            approve,
          ),
        );
      },
    );
  }
  r.post(
    "/payment-cases/:id/resolve",
    label,
    reconcile,
    validate(z.object({ params, body: s.resolution })),
    async (_, res) => {
      success(
        res,
        await resolve(
          store,
          res.locals.actor,
          res.locals.requestId,
          res.locals.input.params.id,
          res.locals.input.body,
        ),
      );
    },
  );
  for (const cases of [true, false]) {
    r.get(
      cases ? "/payment-cases" : "/payment-movements",
      label,
      read,
      validate(z.object({ query: cases ? s.queue : s.list })),
      async (_, res) => {
        const q = res.locals.input.query;
        const items = await store.rows(
          cases
            ? `SELECT * FROM payment_reconciliation_cases WHERE ($1::text IS NULL OR status=$1) AND ($4::uuid IS NULL OR movement_id=$4) AND ($5::uuid IS NULL OR purchase_id=$5)
ORDER BY (status='RESOLVED'),priority DESC,detected_at,id LIMIT $2 OFFSET $3`
            : `SELECT id,version,method_id,source,verification,status,amount,currency,operation_at,received_at FROM payment_movements WHERE ($1::text IS NULL OR status=$1) ORDER BY received_at DESC,id LIMIT $2 OFFSET $3`,
          q.status ?? null,
          q.pageSize,
          (q.page - 1) * q.pageSize,
          ...(cases ? [q.movementId ?? null, q.purchaseId ?? null] : []),
        );
        success(res, { items, page: q.page, pageSize: q.pageSize });
      },
    );
  }
  for (const report of [true, false]) {
    r.get(
      report ? "/raffles/:id/financial-summary" : "/payment-movements/:id",
      label,
      read,
      validate(z.object({ params })),
      async (_, res) => {
        const row = await store.one(
          report
            ? summary
            : `SELECT m.*,CASE WHEN v.movement_id IS NOT NULL THEN jsonb_build_object('actorId',v.actor_id,'reason',v.reason,'note',v.note,'previousStatus',v.previous_status,'requestId',v.request_id,'at',v.created_at) END AS "voiding"
FROM payment_movements m LEFT JOIN payment_movement_voids v ON v.movement_id=m.id WHERE m.id=$1`,
          res.locals.input.params.id,
        );
        if (!row) throw new NotFoundError();
        success(res, row);
      },
    );
  }
  return r;
}
