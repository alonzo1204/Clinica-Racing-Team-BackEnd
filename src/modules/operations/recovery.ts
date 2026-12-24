import type { z } from "zod";
import type { Store } from "../identity/store.js";
import type { Actor } from "../identity/sessions.js";
import { authorize } from "../identity/accounts.js";
import { AuditService } from "../audit/audit.service.js";
import { ConflictError, NotFoundError } from "../../shared/errors/http.js";
import { cloneJob } from "../automation/service.js";
import type { recoveryCommand, TargetType } from "./schema.js";
export type Assessment = {
  eligible: boolean;
  code: string;
  requiresConfirmation: boolean;
  status: string;
  version: number;
  correlationId: string;
};
// The domain permission applies on top of operations.recover.
export const domainPermission: Record<TargetType, string> = {
  JOB: "automation.manage",
  NOTIFICATION: "delivery.manage",
  ALERT: "automation.manage",
  PROVIDER_EVENT: "payment.reconcile",
};
type Verdict = { code: string; confirm?: boolean };
const ok = (confirm = false): Verdict => ({ code: "ELIGIBLE", confirm });
const no = (code: string): Verdict => ({ code });
// Effects already applied, sensitive work and unsafe states are never replayed.
async function verdict(tx: Store, type: TargetType, id: string, lock: boolean) {
  const tail = lock ? " FOR UPDATE" : "";
  if (type === "JOB") {
    const d = await tx.one<{
      sensitive: boolean;
      blocked: boolean;
      code: string;
    }>(
      `SELECT d.sensitive,(NOT d.enabled OR d.paused_at IS NOT NULL) blocked,d.code FROM automation_definitions d
 JOIN automation_jobs j ON j.definition_code=d.code WHERE j.id=$1` +
        (lock ? " FOR NO KEY UPDATE OF d" : ""),
      id,
    );
    if (!d) throw new NotFoundError();
    const row = (await tx.one<{ status: string; version: number }>(
      "SELECT status,version FROM automation_jobs WHERE id=$1" + tail,
      id,
    ))!;
    const retried = await tx.one(
      "SELECT id FROM automation_jobs WHERE retry_of=$1",
      id,
    );
    const busy = await tx.one(
      "SELECT id FROM automation_jobs WHERE definition_code=$1 AND origin<>'SCHEDULER' AND status IN ('PENDING','RETRY','RUNNING')",
      d.code,
    );
    const v = d.sensitive
      ? no("SENSITIVE_REQUIRES_MANUAL_RUN")
      : row.status === "UNCERTAIN"
        ? no("REQUIRES_MANUAL_REVIEW")
        : !["FAILED", "CANCELLED"].includes(row.status)
          ? no("NOT_RECOVERABLE_STATE")
          : retried
            ? no("ALREADY_RECOVERED")
            : d.blocked
              ? no("DEFINITION_DISABLED")
              : busy
                ? no("ACTIVE_REQUEST_EXISTS")
                : ok();
    return { ...v, ...row };
  }
  if (type === "PROVIDER_EVENT") {
    const row = await tx.one<{
      status: string;
      version: number;
      movement_id: string | null;
      correlation_id: string;
    }>(
      "SELECT status,version,movement_id,correlation_id FROM provider_events WHERE id=$1" +
        tail,
      id,
    );
    if (!row) throw new NotFoundError();
    const v =
      row.movement_id || row.status === "PROCESSED"
        ? no("ALREADY_APPLIED")
        : row.status === "FAILED"
          ? ok()
          : row.status === "UNCERTAIN" || row.status === "REVIEW"
            ? ok(true)
            : no("NOT_RECOVERABLE_STATE");
    return { ...v, ...row };
  }
  const table =
    type === "NOTIFICATION" ? "notification_deliveries" : "alert_deliveries";
  const row = await tx.one<{
    status: string;
    version: number;
    attempts: number;
  }>(`SELECT status,version,attempts FROM ${table} WHERE id=$1` + tail, id);
  if (!row) throw new NotFoundError();
  const retryable =
    type === "NOTIFICATION"
      ? ["TEMPORARY", "DISABLED"]
      : ["TEMPORARY", "PERMANENT", "EXPIRED"];
  const v =
    row.status === "SENT"
      ? no("ALREADY_DELIVERED")
      : type === "NOTIFICATION" && row.attempts >= 3
        ? no("ATTEMPTS_EXHAUSTED")
        : row.status === "UNCERTAIN"
          ? ok(true)
          : retryable.includes(row.status)
            ? ok()
            : no(
                row.status === "PERMANENT"
                  ? "PERMANENT_FAILURE"
                  : "NOT_RECOVERABLE_STATE",
              );
  return { ...v, ...row };
}
export async function assess(
  tx: Store,
  type: TargetType,
  id: string,
  lock = false,
): Promise<Assessment> {
  const v = (await verdict(tx, type, id, lock)) as Verdict & {
    status: string;
    version: number;
    correlation_id?: string;
  };
  return {
    eligible: v.code === "ELIGIBLE",
    code: v.code,
    requiresConfirmation: !!v.confirm,
    status: v.status,
    version: v.version,
    correlationId: v.correlation_id ?? id,
  };
}
async function apply(
  tx: Store,
  actor: Actor,
  requestId: string,
  v: z.infer<typeof recoveryCommand>,
) {
  if (v.targetType === "JOB")
    return (
      await cloneJob(tx, actor, requestId, v.targetId, v.version, v.reason)
    ).id;
  if (v.targetType === "ALERT") {
    await tx.rows(
      `UPDATE alert_deliveries SET status='PENDING',next_attempt_at=clock_timestamp(),created_at=clock_timestamp(),
 max_attempts=greatest(max_attempts,attempts+1),error_code=NULL,version=version+1 WHERE id=$1 RETURNING id`,
      v.targetId,
    );
    return v.targetId;
  }
  const notification = v.targetType === "NOTIFICATION";
  await tx.rows(
    notification
      ? "UPDATE notification_deliveries SET status='PENDING',next_attempt_at=clock_timestamp(),version=version+1 WHERE id=$1 RETURNING id"
      : "UPDATE provider_events SET status='PENDING',error_code=NULL,version=version+1,updated_at=clock_timestamp() WHERE id=$1 RETURNING id",
    v.targetId,
  );
  const resource = notification ? "notification_delivery" : "provider_event";
  await AuditService.record(
    tx,
    { actor: actor.admin, requestId },
    { resource, action: `${resource}.updated`, id: v.targetId },
  );
  return v.targetId;
}
export const recoveryFields = `id,idempotency_key AS "idempotencyKey",target_type AS "targetType",target_id AS "targetId",
 actor_id AS "actorId",reason,status,result_code AS "resultCode",result_ref AS "resultRef",
 correlation_id AS "correlationId",previous_status AS "previousStatus",created_at AS "createdAt"`;
type Record_ = {
  id: string;
  targetType: string;
  targetId: string;
  actorId: string;
  status: "COMPLETED" | "REJECTED";
  resultCode: string;
};
export async function recoverTarget(
  store: Store,
  actor: Actor,
  requestId: string,
  v: z.infer<typeof recoveryCommand>,
) {
  return store.atomic(async (tx) => {
    await authorize(tx, actor, "operations.recover", true);
    await authorize(tx, actor, domainPermission[v.targetType], true);
    // One decision at a time for a key and for a target.
    // Separate namespaces, always taken in this order, cannot deadlock.
    for (const [space, lock] of [
      [20261227, v.idempotencyKey],
      [20261228, v.targetId],
    ] as const)
      await tx.rows(
        "SELECT pg_advisory_xact_lock($1,hashtext($2))",
        space,
        lock,
      );
    const prior = await tx.one<Record_>(
      `SELECT ${recoveryFields} FROM recovery_requests WHERE idempotency_key=$1`,
      v.idempotencyKey,
    );
    if (prior) {
      if (
        prior.targetId !== v.targetId ||
        prior.targetType !== v.targetType ||
        prior.actorId !== actor.admin
      )
        throw new ConflictError();
      return { ...prior, replayed: true };
    }
    const a = await assess(tx, v.targetType, v.targetId, true);
    const code = !a.eligible
      ? a.code
      : a.version !== v.version
        ? "STALE_VERSION"
        : a.requiresConfirmation && !v.confirmNotDelivered
          ? "CONFIRMATION_REQUIRED"
          : "RECOVERY_SCHEDULED";
    const accepted = code === "RECOVERY_SCHEDULED";
    const ref = accepted ? await apply(tx, actor, requestId, v) : null;
    const saved = (await tx.one<Record_>(
      `INSERT INTO recovery_requests(idempotency_key,target_type,target_id,actor_id,reason,status,result_code,result_ref,correlation_id,previous_status,confirmed_not_delivered)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING ${recoveryFields}`,
      v.idempotencyKey,
      v.targetType,
      v.targetId,
      actor.admin,
      v.reason,
      accepted ? "COMPLETED" : "REJECTED",
      code,
      ref,
      a.correlationId,
      a.status,
      !!v.confirmNotDelivered,
    ))!;
    await AuditService.record(
      tx,
      { actor: actor.admin, requestId },
      {
        resource: "recovery_request",
        action: "recovery_request.created",
        id: saved.id,
      },
    );
    return { ...saved, replayed: false };
  });
}
