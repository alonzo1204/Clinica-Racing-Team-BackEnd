import { randomUUID } from "node:crypto";
import { isTestConnection } from "../../database/connection.js";
import type { Store } from "../identity/store.js";
import { authorize } from "../identity/accounts.js";
import type { Actor } from "../identity/sessions.js";
import { AuditService } from "../audit/audit.service.js";
import { ConflictError, ForbiddenError } from "../../shared/errors/http.js";
import { render, subject, plain, type Kind } from "./templates.js";

type Outcome = "SENT" | "TEMPORARY" | "PERMANENT" | "UNCERTAIN";
type Receipt = { outcome: Outcome; externalId?: string };
export type Adapter = {
  kind: "real" | "test";
  send: (message: {
    destination: string;
    subject: string;
    text: string;
    body: string;
    key: string;
    signal: AbortSignal;
  }) => Promise<Receipt>;
};
const bounded = (n: number) => {
  if (!Number.isInteger(n) || n < 1 || n > 50)
    throw new RangeError("Expected 1..50");
  return n;
};
export async function consumeEvents(store: Store, limit = 20) {
  return store.atomic(async (tx) => {
    const events = await tx.rows<{
      id: string;
      purchase_id: string;
      ticket_mode: string;
    }>(
      `SELECT id,purchase_id,ticket_mode FROM domain_events WHERE kind='PURCHASE_CONFIRMED' AND status='PENDING' ORDER BY created_at,id LIMIT $1 FOR UPDATE SKIP LOCKED`,
      bounded(limit),
    );
    for (const e of events) {
      const kind =
        e.ticket_mode === "LEGACY" ? "LEGACY_ENTITLEMENT" : "TICKETS_AVAILABLE";
      await tx.rows(
        `INSERT INTO notification_deliveries(domain_event_id,purchase_id,kind,dedup_key)
SELECT $1::uuid,$2,k,$1::text||':'||k FROM unnest(ARRAY['PURCHASE_CONFIRMED',$3::text]) k ON CONFLICT(dedup_key) DO NOTHING RETURNING id`,
        e.id,
        e.purchase_id,
        kind,
      );
      await tx.rows(
        "UPDATE domain_events SET status='PROCESSED' WHERE id=$1 RETURNING id",
        e.id,
      );
    }
    return events.length;
  });
}
// MP-13 can call this after committing the last issuance segment.
export async function legacyReady(store: Store, purchaseId: string) {
  return store.rows(
    `INSERT INTO notification_deliveries(domain_event_id,purchase_id,kind,dedup_key)
SELECT d.id,d.purchase_id,'LEGACY_AVAILABLE',d.id::text||':LEGACY_AVAILABLE' FROM domain_events d JOIN ticket_entitlements h USING(purchase_id)
WHERE d.purchase_id=$1 AND d.ticket_mode='LEGACY' AND h.status='ISSUED' AND h.units=(SELECT count(*) FROM raffle_tickets WHERE purchase_id=$1 AND status='ASSIGNED')
ON CONFLICT(dedup_key) DO NOTHING RETURNING id`,
    purchaseId,
  );
}
export async function recoverInterrupted(store: Store, limit = 20) {
  return store.atomic(async (tx) => {
    const rows = await tx.rows<{ id: string }>(
      `WITH expired AS (SELECT id FROM notification_deliveries WHERE status='SENDING' AND lease_until<=clock_timestamp() ORDER BY lease_until,id LIMIT $1 FOR UPDATE SKIP LOCKED)
UPDATE notification_deliveries SET status='UNCERTAIN',version=version+1,lease_until=NULL WHERE id IN (SELECT id FROM expired) RETURNING id`,
      bounded(limit),
    );
    if (rows.length)
      await tx.rows(
        "UPDATE notification_attempts SET finished_at=clock_timestamp(),outcome='UNCERTAIN' WHERE delivery_id=ANY($1::uuid[]) AND finished_at IS NULL RETURNING id",
        rows.map((x) => x.id),
      );
    return rows.length;
  });
}
type Job = {
  id: string;
  kind: Kind;
  purchase_id: string;
  dedup_key: string;
  attempts: number;
  email: string;
  code: string;
  name: string | null;
  event: string;
  mode: string;
};
async function claim(store: Store, enabled: boolean) {
  return store.atomic(async (tx) => {
    const job =
      await tx.one<Job>(`SELECT n.*,c.email,p.code,b.name,e.name event,e.ticket_mode mode FROM notification_deliveries n JOIN purchases p ON n.purchase_id=p.id JOIN customers c ON c.id=p.customer_id JOIN raffle_events e ON e.id=p.event_id CROSS JOIN business_settings b
WHERE n.channel='EMAIL' AND n.status IN ('PENDING','TEMPORARY') AND n.next_attempt_at<=clock_timestamp()AND n.attempts<10 AND p.status='CONFIRMED'
ORDER BY n.next_attempt_at,n.id LIMIT 1 FOR UPDATE OF n SKIP LOCKED`);
    if (!job) return;
    if (!enabled) {
      await tx.rows(
        "UPDATE notification_deliveries SET status='DISABLED',next_attempt_at=NULL,version=version+1 WHERE id=$1 RETURNING id",
        job.id,
      );
      return { job, attempt: null };
    }
    const attempt = randomUUID();
    await tx.rows(
      "UPDATE notification_deliveries SET status='SENDING',next_attempt_at=NULL,attempts=attempts+1,lease_until=clock_timestamp()+interval '2 minutes',version=version+1 WHERE id=$1 RETURNING id",
      job.id,
    );
    await tx.rows(
      "INSERT INTO notification_attempts(id,delivery_id,ordinal) VALUES($1,$2,$3) RETURNING id",
      attempt,
      job.id,
      job.attempts + 1,
    );
    return { job, attempt };
  });
}
async function finish(store: Store, job: Job, attempt: string, r: Receipt) {
  const external =
    r.externalId && /^[a-zA-Z0-9_-]{1,100}$/.test(r.externalId)
      ? r.externalId
      : null;
  const outcome = r.outcome === "SENT" && !external ? "UNCERTAIN" : r.outcome;
  await store.atomic(async (tx) => {
    const changed = await tx.one(
      `UPDATE notification_deliveries SET status=$2,lease_until=NULL,version=version+1,
sent_at=CASE WHEN $2='SENT' THEN clock_timestamp() END,next_attempt_at=CASE WHEN $2='TEMPORARY' AND attempts<3 THEN clock_timestamp()+CASE attempts WHEN 1 THEN interval '5 minutes' ELSE interval '1 hour' END END
WHERE id=$1 AND status='SENDING' AND attempts=$3 RETURNING id`,
      job.id,
      outcome,
      job.attempts + 1,
    );
    if (changed)
      await tx.rows(
        "UPDATE notification_attempts SET outcome=$2,external_id=$3,finished_at=clock_timestamp() WHERE id=$1 RETURNING id",
        attempt,
        outcome,
        external,
      );
  });
}
export async function dispatch(store: Store, adapter?: Adapter, limit = 20) {
  if (
    adapter?.kind === "test" &&
    (process.env.NODE_ENV !== "test" || !isTestConnection(store.db))
  )
    throw new ForbiddenError();
  let count = 0;
  while (count < bounded(limit)) {
    const item = await claim(store, !!adapter);
    if (!item) break;
    count++;
    const { job, attempt } = item;
    if (!attempt || !adapter) continue;
    let result: Receipt;
    try {
      result = await adapter.send({
        destination: job.email,
        subject: subject(job.kind),
        text: plain(job.kind, job.name, job.event, job.code),
        body: render(job.kind, job.name, job.event, job.code),
        key: job.dedup_key,
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      result = { outcome: "UNCERTAIN" };
    }
    await finish(store, job, attempt, result);
  }
  return count;
}
export async function retry(
  store: Store,
  actor: Actor,
  id: string,
  version: number,
  requestId: string,
) {
  return store.atomic(async (tx) => {
    await authorize(tx, actor, "delivery.manage", true);
    // Automatic retries stop at three. A person may requeue up to ten, and an
    // uncertain send only while the provider still deduplicates its key.
    const row = await tx.one(
      `UPDATE notification_deliveries SET status='PENDING',next_attempt_at=clock_timestamp(),version=version+1
 WHERE id=$1 AND version=$2 AND attempts<10 AND (status IN ('DISABLED','TEMPORARY') OR (status='UNCERTAIN' AND
 (SELECT min(started_at) FROM notification_attempts WHERE delivery_id=$1)>clock_timestamp()-interval '23 hours'))
 RETURNING id,status,version`,
      id,
      version,
    );
    if (!row) throw new ConflictError();
    await AuditService.record(
      tx,
      { actor: actor.admin, requestId },
      {
        resource: "notification_delivery",
        action: "notification_delivery.updated",
        id,
      },
    );
    return row;
  });
}
