import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../shared/errors/http.js";
import { AuditService, type Trace } from "../audit/audit.service.js";
import { authorize } from "../identity/accounts.js";
import type { Actor } from "../identity/sessions.js";
import type { Store } from "../identity/store.js";
import { digest } from "../identity/secrets.js";
import { lockOrder, expireLocked } from "../purchases/orders.js";
import { TicketEngine } from "../tickets/engine.js";
import { flag, testFeedOnly, type Movement } from "./movements.js";
import { evaluate, type Attempt, type Event } from "./reconciliation.js";
import { retryOnDeadlock } from "../../shared/retry.js";
import type { Decision } from "./schema.js";

type Caller =
  | { actor: Actor; toleranceSeconds?: number }
  | { source: "TEST_FEED"; authenticated: boolean; enabled: boolean };
export function decide(
  store: Store,
  caller: Caller,
  requestId: string,
  v: Decision,
  approve = true,
) {
  const work = () =>
    store.atomic(async (tx) => {
      const actor = "actor" in caller ? caller.actor : null;
      if ("actor" in caller)
        await authorize(
          tx,
          caller.actor,
          approve ? "payment.approve" : "payment.reconcile",
          true,
        );
      else {
        await testFeedOnly(tx);
        if (
          !caller.enabled ||
          !caller.authenticated ||
          caller.source !== "TEST_FEED"
        )
          throw new ForbiddenError();
      }
      const trace: Trace = actor
        ? { actor: actor.admin, requestId }
        : { process: "finance.automatic", requestId };
      const hash = digest(
        JSON.stringify([
          actor?.admin ?? "AUTOMATIC",
          approve,
          Object.entries(v).sort(),
        ]),
      );
      const { order: p, at } = await lockOrder(tx, v.purchaseId);
      const r = await tx.one<{
        released_at: Date | null;
        committed_at: Date | null;
      }>(
        "SELECT released_at,committed_at FROM purchase_reservations WHERE purchase_id=$1 FOR UPDATE",
        p.id,
      );
      const a = await tx.one<Attempt>(
        `SELECT t.*,f.checksum,(f.status='available' AND f.visibility='private' AND f.purpose='receipt') available FROM payment_attempts t JOIN media_assets f ON f.id=t.receipt_id WHERE t.id=$1 AND t.purchase_id=$2 FOR UPDATE OF t`,
        v.attemptId,
        p.id,
      );
      const m = await tx.one<Movement>(
        "SELECT * FROM payment_movements WHERE id=$1 FOR UPDATE",
        v.movementId,
      );
      if (!m || !a || !r) throw new NotFoundError();
      if (m.source === "TEST_FEED") await testFeedOnly(tx);
      if (!actor && m.source !== "TEST_FEED") throw new ForbiddenError();
      // Serialize cross-event keys in a stable order before checking receipts and references.
      const keys = [
        v.idempotencyKey,
        a.checksum,
        JSON.stringify([m.channel, m.destination, m.reference]),
        JSON.stringify(["reference", m.reference]),
      ];
      await tx.rows(
        "SELECT pg_advisory_xact_lock(k) FROM (SELECT DISTINCT hashtextextended(s,11) k FROM unnest($1::text[]) s ORDER BY k) locks",
        keys,
      );
      const prior = await tx.one<{ payload_hash: string; result: object }>(
        "SELECT payload_hash,result FROM payment_decisions WHERE id=$1",
        v.idempotencyKey,
      );
      if (prior) {
        if (prior.payload_hash !== hash) throw new ConflictError();
        return prior.result;
      }
      if (m.status === "VOIDED") throw new ConflictError();
      if (
        p.status !== "CONFIRMED" &&
        m.status !== "CONSUMED" &&
        (p.version !== v.purchaseVersion ||
          a.version !== v.version ||
          m.version !== v.movementVersion)
      )
        throw new ConflictError();
      const e = await tx.one<Event>(
        `SELECT state,capacity,archived_at,closes_at,ticket_mode AS "ticketMode",block_size AS "blockSize",refill_threshold AS "refillThreshold" FROM raffle_events WHERE id=$1`,
        p.eventId,
      );
      if (!e) throw new NotFoundError();
      const tolerance = "actor" in caller ? (caller.toleranceSeconds ?? 0) : 0;
      const classification = await evaluate(
        tx,
        e,
        p,
        a,
        m,
        at,
        !!(r.released_at || r.committed_at),
        tolerance * 1000,
      );
      let approvalId: string | null = null;
      if (classification !== "MATCHED") {
        await flag(tx, trace, m.id, classification, p.id, a.id);
        await tx.rows(
          "UPDATE payment_movements SET status='REVIEW',version=version+1 WHERE id=$1 AND status='UNMATCHED' RETURNING id",
          m.id,
        );
      } else if (approve) {
        const saved = await tx.one<{ id: string }>(
          `INSERT INTO payment_approvals(purchase_id,event_id,attempt_id,movement_id,method_id,amount,currency,reference,channel,destination,receipt_checksum,mode,actor_id,reason)
VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
          p.id,
          p.eventId,
          a.id,
          m.id,
          m.method_id,
          m.amount,
          m.currency,
          m.reference,
          m.channel,
          m.destination,
          a.checksum,
          actor ? "MANUAL" : "AUTOMATIC",
          actor?.admin ?? null,
          actor ? v.reason : "VERIFIED_FEED",
        );
        approvalId = saved!.id;
        await tx.rows(
          "UPDATE payment_movements SET status='CONSUMED',version=version+1 WHERE id=$1 RETURNING id",
          m.id,
        );
        await tx.rows(
          "UPDATE payment_attempts SET status='APPROVED',version=version+1,updated_at=clock_timestamp() WHERE id=$1 RETURNING id",
          a.id,
        );
        await tx.rows(
          "UPDATE purchase_reservations SET committed_at=$2 WHERE purchase_id=$1 RETURNING id",
          p.id,
          at,
        );
        await tx.rows(
          "UPDATE purchases SET status='CONFIRMED',version=version+1,updated_at=clock_timestamp() WHERE id=$1 RETURNING id",
          p.id,
        );
        await TicketEngine.register(tx, p.eventId, p.id, trace);
        await AuditService.record(tx, trace, {
          resource: "payment_approval",
          action: "payment_approval.created",
          id: approvalId,
        });
        await tx.rows(
          "UPDATE payment_reconciliation_cases SET status='RESOLVED',resolution='MATCHED',version=version+1 WHERE movement_id=$1 AND reason='UNMATCHED' AND purchase_id IS NULL AND status<>'RESOLVED' RETURNING id",
          m.id,
        );
        await tx.rows(
          "INSERT INTO domain_events(kind,purchase_id,event_id,ticket_mode,dedup_key) VALUES('PURCHASE_CONFIRMED',$1,$2,$3,$4) RETURNING id",
          p.id,
          p.eventId,
          e.ticketMode,
          "confirmed:" + p.id,
        );
      }
      if (p.status === "EXPIRED")
        await expireLocked(tx, p.eventId, at, requestId);
      const result = {
        classification,
        approvalId,
        purchaseId: p.id,
        ticketMode: e.ticketMode,
        ...(tolerance ? { timeToleranceSeconds: tolerance } : {}),
      };
      await tx.rows(
        "INSERT INTO payment_decisions(id,payload_hash,movement_id,result) VALUES($1,$2,$3,$4) RETURNING id",
        v.idempotencyKey,
        hash,
        m.id,
        JSON.stringify(result),
      );
      await AuditService.record(tx, trace, {
        resource: "payment_decision",
        action: "payment_decision.created",
        id: v.idempotencyKey,
      });
      return result;
    });
  return retryOnDeadlock(work);
}
