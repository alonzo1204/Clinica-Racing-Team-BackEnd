import { isTestConnection } from "../../database/connection.js";
import type { z } from "zod";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../../shared/errors/http.js";
import { AuditService, type Trace } from "../audit/audit.service.js";
import type { Store } from "../identity/store.js";
import { authorize } from "../identity/accounts.js";
import type { Actor } from "../identity/sessions.js";
import { clock } from "../raffles/repository.js";
import type { movement, resolution } from "./schema.js";
export type Movement = {
  id: string;
  source: string;
  verification: string;
  version: number;
  status: string;
  amount: string;
  currency: string;
  destination: string;
  channel: string;
  reference: string;
  method_id: string;
  operation_at: Date;
};
export async function testFeedOnly(tx: Store) {
  if (
    process.env.NODE_ENV !== "test" ||
    !isTestConnection(tx.db) ||
    !(await tx.one(
      "SELECT 1 WHERE current_database()='clinica_racing_team_test' AND current_user='crt_test'",
    ))
  )
    throw new ForbiddenError();
}
export async function flag(
  tx: Store,
  trace: Trace,
  movement: string,
  reason: string,
  purchase?: string,
  attempt?: string,
) {
  const row = await tx.one<{ id: string }>(
    `INSERT INTO payment_reconciliation_cases(movement_id,purchase_id,attempt_id,reason,priority) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id`,
    movement,
    purchase ?? null,
    attempt ?? null,
    reason,
    reason === "UNMATCHED" ? 1 : 2,
  );
  if (row)
    await AuditService.record(tx, trace, {
      resource: "payment_case",
      action: "payment_case.created",
      id: row.id,
    });
}
export async function recordMovement(
  store: Store,
  actor: Actor | null,
  requestId: string,
  v: z.infer<typeof movement>,
) {
  return store.atomic(async (tx) => {
    if (actor) await authorize(tx, actor, "payment.verify", true);
    else await testFeedOnly(tx);
    const trace: Trace = actor
      ? { actor: actor.admin, requestId }
      : { process: "finance.automatic", requestId };
    if (
      Date.parse(v.operationAt) > clock.now().getTime() ||
      !(await tx.one("SELECT id FROM payment_methods WHERE id=$1", v.methodId))
    )
      throw new ValidationError();
    const source = actor ? "MANUAL" : "TEST_FEED";
    await tx.rows(
      "SELECT pg_advisory_xact_lock(hashtextextended($1,11))",
      JSON.stringify([v.channel, v.destination, v.reference]),
    );
    const values = [
      source,
      v.externalId,
      v.reference,
      v.channel,
      v.destination,
      v.methodId,
      v.amount,
      v.currency,
      v.operationAt,
      v.evidenceRef,
    ];
    const saved = await tx.one<{ id: string }>(
      `INSERT INTO payment_movements(source,external_id,reference,channel,destination,method_id,amount,currency,operation_at,evidence_ref,verified_by)
VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT(source,external_id) DO NOTHING RETURNING id`,
      ...values,
      actor?.admin ?? null,
    );
    if (!saved) {
      const same = await tx.one(
        `SELECT id FROM payment_movements WHERE source=$1 AND external_id=$2 AND reference=$3 AND channel=$4 AND destination=$5 AND method_id=$6 AND amount=$7 AND currency=$8 AND operation_at=$9 AND evidence_ref=$10`,
        ...values,
      );
      if (!same) throw new ConflictError();
      return same;
    }
    await AuditService.record(tx, trace, {
      resource: "payment_movement",
      action: "payment_movement.created",
      id: saved.id,
    });
    const duplicate = await tx.one(
      "SELECT id FROM payment_movements WHERE reference=$1 AND channel=$2 AND destination=$3 AND id<>$4",
      v.reference,
      v.channel,
      v.destination,
      saved.id,
    );
    await flag(tx, trace, saved.id, duplicate ? "DUPLICATE" : "UNMATCHED");
    return saved;
  });
}
export async function resolve(
  store: Store,
  actor: Actor,
  requestId: string,
  id: string,
  v: z.infer<typeof resolution>,
) {
  return store.atomic(async (tx) => {
    await authorize(tx, actor, "payment.reconcile", true);
    const item = await tx.one<{
      status: string;
      version: number;
      assignee: string;
    }>(
      "SELECT status,version,assignee FROM payment_reconciliation_cases WHERE id=$1 FOR UPDATE",
      id,
    );
    if (!item) throw new NotFoundError();
    const claim = v.action === "CLAIM";
    if (
      item.version !== v.version ||
      (claim
        ? item.status !== "OPEN"
        : item.status !== "REVIEWING" || item.assignee !== actor.admin)
    )
      throw new ConflictError();
    const result = await tx.one(
      "UPDATE payment_reconciliation_cases SET assignee=$2,status=$3,resolution=$4,version=version+1 WHERE id=$1 RETURNING id,status,version",
      id,
      actor.admin,
      claim ? "REVIEWING" : "RESOLVED",
      claim ? null : v.action,
    );
    await AuditService.record(
      tx,
      { actor: actor.admin, requestId },
      { resource: "payment_case", action: "payment_case.updated", id },
    );
    return result;
  });
}
