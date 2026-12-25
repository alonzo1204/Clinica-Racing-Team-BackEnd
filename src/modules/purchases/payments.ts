import { retryOnDeadlock } from "../../shared/retry.js";
import type { z } from "zod";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../../shared/errors/http.js";
import { AuditService } from "../audit/audit.service.js";
import { authorize } from "../identity/accounts.js";
import type { Actor } from "../identity/sessions.js";
import type { Store } from "../identity/store.js";
import type { MediaService } from "../media/media.service.js";
import {
  current,
  trace,
  type Principal,
  type CustomerIdentity,
} from "./identity.js";
import { detail, lockOrder, lockEvent } from "./orders.js";
import { enabled } from "./methods.js";
import type { attempt, claim } from "./schema.js";
export async function submit(
  store: Store,
  media: MediaService,
  a: Principal,
  id: string,
  input: z.infer<typeof attempt>,
  mime: string,
  bytes: Buffer,
  requestId: string,
) {
  const initial = await detail(store, id, a);
  if (
    initial.version !== input.version ||
    !["PENDING_PAYMENT", "PAYMENT_REJECTED"].includes(initial.status)
  )
    throw new ConflictError();
  if (initial.total !== input.declared) throw new ValidationError();
  return media.withReceipt(id, mime, bytes, requestId, async (tx, receipt) => {
    const { order, at } = await lockOrder(tx, id, a);
    if (
      order.version !== input.version ||
      !["PENDING_PAYMENT", "PAYMENT_REJECTED"].includes(order.status)
    )
      throw new ConflictError();
    if (
      order.total !== input.declared ||
      Date.parse(input.operationAt) > at.getTime()
    )
      throw new ValidationError();
    const method = (
      await enabled(tx, order.eventId, order.currency, true)
    ).find((m) => m.id === input.methodId);
    if (!method) throw new ConflictError();
    const saved = await tx.one<{ id: string }>(
      `INSERT INTO payment_attempts(purchase_id,event_id,method_id,destination_snapshot,expected,declared,currency,reference,operation_at,receipt_id,submitted_at)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      id,
      order.eventId,
      method.id,
      JSON.stringify(method),
      order.total,
      input.declared,
      order.currency,
      input.reference,
      input.operationAt,
      receipt,
      at,
    );
    await tx.rows(
      "UPDATE purchases SET status='UNDER_REVIEW',version=version+1,updated_at=clock_timestamp() WHERE id=$1 RETURNING id",
      id,
    );
    const log = trace(requestId, a.kind === "guest");
    await AuditService.record(tx, log, {
      resource: "payment_attempt",
      action: "payment_attempt.created",
      id: saved!.id,
      after: {
        version: 1,
        status: "SUBMITTED",
        purchaseId: id,
        methodId: method.id,
      },
    });
    const after = await detail(tx, id, a, at);
    await AuditService.record(tx, log, {
      resource: "purchase",
      action: "purchase.updated",
      id,
      before: order,
      after,
    });
    return after;
  });
}
export async function review(
  store: Store,
  actor: Actor,
  id: string,
  attemptId: string,
  version: number,
  requestId: string,
  reason?: string,
) {
  return store.atomic(async (tx) => {
    await authorize(tx, actor, "payment.review", true);
    const { order, at } = await lockOrder(tx, id);
    const attempt = await tx.one<{ version: number; status: string }>(
      "SELECT version,status FROM payment_attempts WHERE id=$1 AND purchase_id=$2 FOR UPDATE",
      attemptId,
      id,
    );
    if (!attempt) throw new NotFoundError();
    if (
      order.status !== "UNDER_REVIEW" ||
      attempt.version !== version ||
      !(reason ? ["SUBMITTED", "UNDER_REVIEW"] : ["SUBMITTED"]).includes(
        attempt.status,
      )
    )
      throw new ConflictError();
    const next = await tx.one(
      "UPDATE payment_attempts SET status=$2,reason=$3,updated_at=clock_timestamp(),version=version+1 WHERE id=$1 RETURNING version,status",
      attemptId,
      reason ? "REJECTED" : "UNDER_REVIEW",
      reason ?? null,
    );
    const log = { actor: actor.admin, requestId };
    await AuditService.record(tx, log, {
      id: attemptId,
      resource: "payment_attempt",
      action: reason ? "payment_attempt.rejected" : "payment_attempt.review",
      before: attempt,
      after: next,
    });
    if (reason) {
      const expired = order.expiresAt <= at;
      await tx.rows(
        "UPDATE purchases SET status=$2,version=version+1,updated_at=clock_timestamp() WHERE id=$1 RETURNING id",
        id,
        expired ? "EXPIRED" : "PAYMENT_REJECTED",
      );
      if (expired)
        await tx.rows(
          "UPDATE purchase_reservations SET released_at=$2 WHERE purchase_id=$1 RETURNING id",
          id,
          at,
        );
      await AuditService.record(tx, log, {
        id,
        resource: "purchase",
        action: "purchase.updated",
        before: order,
        after: await detail(tx, id, undefined, at),
      });
    }
    return detail(tx, id, undefined, at);
  });
}
export async function evidence(
  store: Store,
  media: MediaService,
  a: Principal | Actor,
  id: string,
  attemptId: string,
  requestId: string,
) {
  const allowed = async () => {
    if ("admin" in a) await authorize(store, a, "payment.evidence.read");
    else await detail(store, id, a);
    return true;
  };
  const file = await media.receipt(id, attemptId, allowed);
  await store.atomic(async (tx) => {
    const log =
      "admin" in a
        ? { actor: a.admin, requestId }
        : trace(requestId, a.kind === "guest");
    if ("admin" in a) await authorize(tx, a, "payment.evidence.read", true);
    else await detail(tx, id, a);
    await AuditService.record(tx, log, {
      resource: "payment_attempt",
      action: "payment_attempt.read",
      id: attemptId,
    });
  });
  return file;
}
export async function ownership(
  auth: CustomerIdentity,
  a: Principal,
  id: string,
  v: z.infer<typeof claim> & { proof?: string },
  ip: string,
  requestId: string,
) {
  const lookup = async (tx: Store) => {
    const user = await current(tx, a);
    return tx.one<{ event_id: string; email: string }>(
      `SELECT p.event_id,c.email FROM purchases p JOIN customers c ON c.id=p.customer_id WHERE p.id=$1 AND p.guest_id IS NOT NULL AND p.account_customer_id IS NULL AND c.email=$2`,
      id,
      user.email,
    );
  };
  const row = await lookup(auth.store);
  if (!row) return false;
  const context = {
    subject: "customer:" + a.id + ":purchase:" + id,
    destination: row.email,
    ip,
    channel: v.channel,
    purpose: "PURCHASE_OWNERSHIP_VERIFICATION",
  } as const;
  if (!v.proof) return auth.verification.request(context);
  const link = () =>
    auth.store.atomic(async (tx) => {
      await lockEvent(tx, row.event_id);
      await current(tx, a, true);
      const latest = await lookup(tx);
      if (
        !latest ||
        latest.email !== row.email ||
        !(await auth.verification.consume(tx, context, v.proof!))
      )
        return false;
      const saved = await tx.one<{ guest_id: string; version: number }>(
        "UPDATE purchases SET account_customer_id=$1,updated_at=clock_timestamp(),version=version+1 WHERE id=$2 AND account_customer_id IS NULL RETURNING guest_id,version",
        a.id,
        id,
      );
      if (!saved) throw new ConflictError();
      await tx.rows(
        "UPDATE guest_sessions SET revoked_at=clock_timestamp() WHERE id=$1 RETURNING id",
        saved.guest_id,
      );
      await AuditService.record(tx, trace(requestId), {
        resource: "purchase",
        action: "purchase.linked",
        id,
        after: { version: saved.version },
      });
      return true;
    });
  return retryOnDeadlock(link);
}
