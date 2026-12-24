import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { ConflictError, NotFoundError } from "../../shared/errors/http.js";
import { success } from "../../shared/http/response.js";
import { validate } from "../../shared/validation/request.js";
import { AuditService } from "../audit/audit.service.js";
import { authorize } from "../identity/accounts.js";
import type { Store } from "../identity/store.js";
import { defaultProviders, describeProviders } from "../providers/provider.js";
import { page } from "./schema.js";
const params = z.strictObject({ id: z.uuid() });
const range = page.extend({
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  provider: z
    .string()
    .regex(/^[A-Z]{3,20}$/)
    .optional(),
});
const results = range.extend({
  status: z
    .enum([
      "VERIFIED_MATCH",
      "REVIEW_REQUIRED",
      "NO_MATCH",
      "AMBIGUOUS",
      "DUPLICATE",
      "INVALID",
      "PROVIDER_UNAVAILABLE",
      "UNCERTAIN",
    ])
    .optional(),
});
const extractions = range.omit({ provider: true }).extend({
  status: z
    .enum([
      "COMPLETED",
      "UNREADABLE",
      "INCOMPLETE",
      "CONFLICTING",
      "INVALID",
      "UNSUPPORTED",
      "FAILED",
    ])
    .optional(),
});
const events = range.extend({
  status: z
    .enum(["PENDING", "PROCESSED", "REVIEW", "FAILED", "UNCERTAIN"])
    .optional(),
});
const resultRows = `SELECT r.id,r.outcome,r.explanation,r.updated_at AS "updatedAt",r.movement_id AS "movementId",m.version AS "movementVersion",
m.status AS "movementStatus",m.amount::text,m.currency,r.attempt_id AS "attemptId",a.version,r.purchase_id AS "purchaseId",
p.version AS "purchaseVersion",e.provider,e.id AS "providerEventId"
FROM reconciliation_results r JOIN payment_movements m ON m.id=r.movement_id
LEFT JOIN payment_attempts a ON a.id=r.attempt_id LEFT JOIN purchases p ON p.id=r.purchase_id
LEFT JOIN LATERAL (SELECT id,provider FROM provider_events WHERE movement_id=r.movement_id ORDER BY received_at LIMIT 1) e ON true`;
const extractionRows = `SELECT x.id,x.status,x.engine,x.fields,x.duplicate_evidence AS "duplicateEvidence",x.similar_evidence AS "similarEvidence",x.attempts,
x.attempt_id AS "attemptId",a.purchase_id AS "purchaseId",x.created_at AS "createdAt",x.updated_at AS "updatedAt"
FROM evidence_extractions x JOIN payment_attempts a ON a.id=x.attempt_id`;
const eventRows = `SELECT id,provider,external_id AS "externalId",transaction_ref AS "transactionRef",status,attempts,error_code AS "errorCode",
correlation_id AS "correlationId",movement_id AS "movementId",version,received_at AS "receivedAt",updated_at AS "updatedAt"`;
// Read models and safe retries only. Confirming or rejecting money stays in the
// existing payment approval, reconciliation and case endpoints.
export function adminReconciliation(
  store: Store,
  permit: (key: string) => RequestHandler,
  label: RequestHandler,
) {
  const r = Router();
  r.get("/payment-providers", label, permit("finance.read"), async (_, res) => {
    success(res, { items: describeProviders(defaultProviders) });
  });
  const lists = [
    {
      path: "/reconciliation-results",
      permission: "finance.read",
      query: results,
      sql: resultRows,
      status: "r.outcome",
      at: "r.updated_at",
      provider: "e.provider",
      id: "r.id",
    },
    {
      path: "/evidence-extractions",
      permission: "payment.evidence.read",
      query: extractions,
      sql: extractionRows,
      status: "x.status",
      at: "x.updated_at",
      provider: "NULL::text",
      id: "x.id",
    },
    {
      path: "/provider-events",
      permission: "finance.read",
      query: events,
      sql: eventRows + " FROM provider_events",
      status: "status",
      at: "received_at",
      provider: "provider",
      id: "id",
    },
  ];
  for (const l of lists) {
    r.get(
      l.path,
      label,
      permit(l.permission),
      validate(z.object({ query: l.query })),
      async (_, res) => {
        const q = res.locals.input.query;
        const items = await store.rows(
          `${l.sql} WHERE ($1::text IS NULL OR ${l.status}=$1) AND ($2::timestamptz IS NULL OR ${l.at}>=$2)
 AND ($3::timestamptz IS NULL OR ${l.at}<$3) AND ($4::text IS NULL OR ${l.provider}=$4) ORDER BY ${l.at} DESC,${l.id} LIMIT $5 OFFSET $6`,
          q.status ?? null,
          q.from ?? null,
          q.to ?? null,
          q.provider ?? null,
          q.pageSize,
          (q.page - 1) * q.pageSize,
        );
        success(res, { items, page: q.page, pageSize: q.pageSize });
      },
    );
    r.get(
      l.path + "/:id",
      label,
      permit(l.permission),
      validate(z.object({ params })),
      async (_, res) => {
        const id = res.locals.input.params.id;
        const row = await store.one(`${l.sql} WHERE ${l.id}=$1`, id);
        if (!row) throw new NotFoundError();
        success(
          res,
          l.path === "/provider-events"
            ? {
                ...row,
                history: await store.rows(
                  `SELECT ordinal,outcome,error_code AS "errorCode",finished_at AS "finishedAt" FROM provider_event_attempts WHERE event_id=$1 ORDER BY ordinal`,
                  id,
                ),
              }
            : row,
        );
      },
    );
  }
  const retries = [
    {
      path: "/provider-events",
      permission: "payment.reconcile",
      resource: "provider_event" as const,
      sql: "UPDATE provider_events SET status='PENDING',error_code=NULL,version=version+1,updated_at=clock_timestamp() WHERE id=$1 AND status IN ('REVIEW','FAILED','UNCERTAIN') AND version=$2 AND movement_id IS NULL RETURNING id",
      body: z.strictObject({ version: z.int().positive() }),
    },
    {
      path: "/evidence-extractions",
      permission: "payment.review",
      resource: "evidence_extraction" as const,
      sql: "UPDATE evidence_extractions SET status='FAILED',attempts=$2,updated_at=clock_timestamp() WHERE id=$1 AND status IN ('FAILED','UNREADABLE','INCOMPLETE') RETURNING id",
      body: z.strictObject({}),
    },
  ];
  for (const t of retries) {
    r.post(
      t.path + "/:id/retry",
      label,
      permit(t.permission),
      validate(z.object({ params, body: t.body })),
      async (_, res) => {
        const { params: p, body } = res.locals.input;
        await store.atomic(async (tx) => {
          await authorize(tx, res.locals.actor, t.permission, true);
          if (!(await tx.one(t.sql, p.id, body.version ?? 0)))
            throw new ConflictError();
          await AuditService.record(
            tx,
            {
              actor: res.locals.actor.admin,
              requestId: res.locals.requestId,
            },
            {
              resource: t.resource,
              action: `${t.resource}.updated`,
              id: p.id,
            },
          );
        });
        success(res, { id: p.id, queued: true });
      },
    );
  }
  return r;
}
