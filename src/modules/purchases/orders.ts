import { compatible } from "../tickets/limits.js";
import { UniqueConstraintError } from "sequelize";
import type { z } from "zod";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../../shared/errors/http.js";
import type { Actor } from "../identity/sessions.js";
import { authorize } from "../identity/accounts.js";
import type { Store } from "../identity/store.js";
import { digest, opaque } from "../identity/secrets.js";
import { AuditService, type Trace } from "../audit/audit.service.js";
import { clock, eventById, events, single } from "../raffles/repository.js";
import {
  createCustomer,
  current,
  guest,
  trace,
  type Principal,
} from "./identity.js";
import { enabled, readPolicy } from "./methods.js";
import type { checkout, purchaseQuery } from "./schema.js";
export type Order = {
  id: string;
  eventId: string;
  status: string;
  version: number;
  units: number;
  currency: string;
  total: string;
  expiresAt: Date;
  createdAt: Date;
};
const fields = `p.id,p.code,p.event_id AS "eventId",p.units,p.unit_price::text AS "unitPrice",p.currency,p.total::text AS total,p.event_version AS "eventVersion",p.policy_version AS "policyVersion",p.terms_id AS "termsId",p.accepted_at AS "acceptedAt",p.expires_at AS "expiresAt",p.created_at AS "createdAt",p.version`;
const effective =
  "CASE WHEN p.status IN ('PENDING_PAYMENT','PAYMENT_REJECTED') AND p.expires_at<=$1 THEN 'EXPIRED' ELSE p.status END";
export async function orders(
  tx: Store,
  q: z.infer<typeof purchaseQuery>,
  a?: Principal,
  id?: string,
  at = clock.now(),
) {
  if (a?.kind === "guest") await guest(tx, a);
  else if (a) await current(tx, a);
  const rows = await tx.rows<Order>(
    `SELECT ${fields},${effective} AS status,r.id AS "reservationId",r.released_at AS "releasedAt",r.committed_at AS "committedAt",
 coalesce((SELECT jsonb_agg(jsonb_build_object('id',t.id,'methodId',t.method_id,'status',t.status,'submittedAt',t.submitted_at,'version',t.version,'reason',t.reason) ORDER BY t.submitted_at DESC,t.id) FROM payment_attempts t WHERE t.purchase_id=p.id),'[]') attempts
 FROM purchases p JOIN purchase_reservations r ON r.purchase_id=p.id
 WHERE ($2::uuid IS NULL OR p.id=$2) AND ($3::uuid IS NULL OR p.event_id=$3) AND ($4::text IS NULL OR ${effective}=$4)
 AND ($5::uuid IS NULL OR p.account_customer_id=$5) AND ($6::uuid IS NULL OR (p.guest_id=$6 AND p.account_customer_id IS NULL))
 ORDER BY p.created_at DESC,p.id LIMIT $7 OFFSET $8`,
    at,
    id ?? null,
    q.eventId ?? null,
    q.status ?? null,
    a?.kind === "customer" ? a.id : null,
    a?.kind === "guest" ? a.id : null,
    q.pageSize,
    (q.page - 1) * q.pageSize,
  );
  if (id && !rows.length) throw new NotFoundError();
  return rows;
}
export async function detail(tx: Store, id: string, a?: Principal, at?: Date) {
  return (await orders(tx, single, a, id, at))[0]!;
}
export async function startGuest(store: Store, slug: string) {
  const e = (
    await events(store, single, clock.now(), false, undefined, slug)
  )[0]!;
  if (!e.eligible) throw new ConflictError();
  const token = opaque();
  const grant = await store.one(
    `INSERT INTO guest_sessions(event_id,token_digest,expires_at) VALUES($1,$2,clock_timestamp()+interval '24 hours') RETURNING expires_at AS "expiresAt"`,
    e.id,
    digest(token),
  );
  return { token, ...grant };
}
export async function lockEvent(tx: Store, key: string, bySlug = false) {
  const row = await tx.one<{ id: string }>(
    "SELECT id FROM raffle_events WHERE " +
      (bySlug ? "slug" : "id") +
      "=$1 FOR UPDATE",
    key,
  );
  if (!row) throw new NotFoundError();
  return { eventId: row.id, at: clock.now() };
}
export async function lockOrder(tx: Store, id: string, a?: Principal) {
  const ref = await tx.one<{ event_id: string }>(
    "SELECT event_id FROM purchases WHERE id=$1",
    id,
  );
  if (!ref) throw new NotFoundError();
  const { at } = await lockEvent(tx, ref.event_id);
  if (a?.kind === "guest") await guest(tx, a, true);
  else if (a) await current(tx, a, true);
  await tx.rows("SELECT id FROM purchases WHERE id=$1 FOR UPDATE", id);
  return { order: await detail(tx, id, a, at), at };
}
// The caller holds the event lock. A submitted attempt keeps the reservation protected.
export async function expireLocked(
  tx: Store,
  id: string,
  at: Date,
  requestId: string,
) {
  const expired = await tx.rows<Order>(
    `UPDATE purchases SET status='EXPIRED',version=version+1,updated_at=clock_timestamp()
 WHERE event_id=$1 AND expires_at<=$2 AND status IN ('PENDING_PAYMENT','PAYMENT_REJECTED')
 AND NOT EXISTS(SELECT FROM payment_attempts t WHERE t.purchase_id=purchases.id AND t.status IN ('SUBMITTED','UNDER_REVIEW','APPROVED'))
 RETURNING id,status,version`,
    id,
    at,
  );
  if (expired.length)
    await tx.rows(
      "UPDATE purchase_reservations SET released_at=$2 WHERE purchase_id=ANY($1::uuid[]) AND released_at IS NULL RETURNING id",
      expired.map((x) => x.id),
      at,
    );
  for (const row of expired)
    await AuditService.record(
      tx,
      { process: "checkout.expiry", requestId },
      {
        resource: "purchase",
        action: "purchase.expired",
        id: row.id,
        after: row,
      },
    );
  return expired.length;
}
export async function capacity(tx: Store, eventId: string, at: Date) {
  const row = await tx.one<{ reserved: number; committed: number }>(
    `SELECT coalesce(sum(p.units) FILTER(WHERE p.status<>'CONFIRMED' AND r.committed_at IS NULL),0)::int AS reserved,
 coalesce(sum(p.units) FILTER(WHERE p.status='CONFIRMED' OR r.committed_at IS NOT NULL),0)::int AS committed
 FROM purchase_reservations r JOIN purchases p ON p.id=r.purchase_id WHERE r.event_id=$1 AND r.released_at IS NULL
 AND (r.committed_at IS NOT NULL OR p.status IN ('UNDER_REVIEW','CONFIRMED') OR (p.status IN ('PENDING_PAYMENT','PAYMENT_REJECTED') AND p.expires_at>$2))`,
    eventId,
    at,
  );
  return row!;
}
export async function buy(
  store: Store,
  a: Principal,
  slug: string,
  v: z.infer<typeof checkout>,
  requestId: string,
) {
  const actorKey = a.kind + ":" + a.id;
  const hash = digest(
    JSON.stringify([slug, v.units, v.termsId, v.guest ?? null]),
  );
  try {
    return await store.atomic(async (tx) => {
      const { eventId, at } = await lockEvent(tx, slug, true);
      const profile =
        a.kind === "customer" ? await current(tx, a, true) : v.guest;
      if (a.kind === "guest" && (await guest(tx, a, true)).event_id !== eventId)
        throw new NotFoundError();
      const prior = await tx.one<{ id: string; payload_digest: string }>(
        "SELECT id,payload_digest FROM purchases WHERE actor_key=$1 AND idempotency_key=$2",
        actorKey,
        v.idempotencyKey,
      );
      if (prior) {
        if (hash !== prior.payload_digest) throw new ConflictError();
        return detail(tx, prior.id, a, at);
      }
      const e = await eventById(tx, eventId, at);
      const policy = await readPolicy(tx, eventId);
      if (
        !e.eligible ||
        !policy ||
        !compatible(e, policy.maxUnits) ||
        v.termsId !== e.currentTermsId ||
        !(await enabled(tx, eventId, e.currency, true)).length
      )
        throw new ConflictError();
      if (
        !profile ||
        (a.kind === "customer" && v.guest) ||
        (policy.requireDocument && !profile.documentNumber) ||
        (policy.requirePhone && !profile.phone)
      )
        throw new ValidationError();
      await expireLocked(tx, eventId, at, requestId);
      const { reserved, committed } = await capacity(tx, eventId, at);
      if (v.units > e.capacity - reserved - committed)
        throw new ConflictError();
      if (v.units < policy.minUnits || v.units > policy.maxUnits)
        throw new ValidationError();
      const active = await tx.one<{ n: number }>(
        `SELECT count(*)::int n FROM purchases p JOIN customers c ON c.id=p.customer_id
 WHERE p.event_id=$1 AND p.status IN ('PENDING_PAYMENT','PAYMENT_REJECTED','UNDER_REVIEW')
 AND (p.account_customer_id=$2 OR c.email=$3 OR (c.document_type=$4 AND c.document_number=$5 AND c.country=$6))`,
        eventId,
        a.kind === "customer" ? a.id : null,
        profile.email,
        profile.documentType ?? null,
        profile.documentNumber ?? null,
        profile.country,
      );
      if (active!.n >= policy.activeLimit) throw new ConflictError();
      const customer =
        a.kind === "customer"
          ? a.id
          : await createCustomer(tx, profile, requestId);
      const log = trace(requestId, a.kind === "guest");
      const created = await tx.one<{ id: string }>(
        "INSERT INTO participants(event_id,customer_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id",
        eventId,
        customer,
      );
      const participant =
        created ??
        (await tx.one<{ id: string }>(
          "SELECT id FROM participants WHERE event_id=$1 AND customer_id=$2",
          eventId,
          customer,
        ));
      if (created)
        await AuditService.record(tx, log, {
          resource: "participant",
          action: "participant.created",
          id: created.id,
          after: { eventId },
        });
      const expires = new Date(
        Math.min(
          Date.parse(e.closesAt),
          at.getTime() + policy.durationMinutes * 60000,
        ),
      );
      const saved = await tx.one<{ id: string }>(
        `INSERT INTO purchases(event_id,participant_id,customer_id,account_customer_id,guest_id,units,unit_price,currency,event_version,policy_version,terms_id,accepted_at,expires_at,actor_key,idempotency_key,payload_digest)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
        eventId,
        participant!.id,
        customer,
        a.kind === "customer" ? a.id : null,
        a.kind === "guest" ? a.id : null,
        v.units,
        e.unitPrice,
        e.currency,
        e.version,
        policy.version,
        v.termsId,
        at,
        expires,
        actorKey,
        v.idempotencyKey,
        hash,
      );
      await tx.rows(
        "INSERT INTO purchase_reservations(purchase_id,event_id) VALUES($1,$2) RETURNING id",
        saved!.id,
        eventId,
      );
      const after = await detail(tx, saved!.id, a, at);
      await AuditService.record(tx, log, {
        resource: "purchase",
        action: "purchase.created",
        id: after.id,
        after,
      });
      return after;
    });
  } catch (e) {
    if (e instanceof UniqueConstraintError) throw new ConflictError();
    throw e;
  }
}
export async function cancel(
  store: Store,
  id: string,
  version: number,
  requestId: string,
  a?: Principal,
  admin?: Actor,
) {
  return store.atomic(async (tx) => {
    if (!a && !admin) throw new NotFoundError();
    if (admin) await authorize(tx, admin, "purchase.manage", true);
    const { order, at } = await lockOrder(tx, id, a);
    if (
      order.version !== version ||
      !["PENDING_PAYMENT", "PAYMENT_REJECTED"].includes(order.status)
    )
      throw new ConflictError();
    await tx.rows(
      "UPDATE purchases SET status='CANCELLED',version=version+1,updated_at=clock_timestamp() WHERE id=$1 RETURNING id",
      id,
    );
    await tx.rows(
      "UPDATE purchase_reservations SET released_at=$2 WHERE purchase_id=$1 RETURNING id",
      id,
      at,
    );
    const after = await detail(tx, id, a, at);
    const log: Trace = admin
      ? { actor: admin.admin, requestId }
      : trace(requestId, a?.kind === "guest");
    await AuditService.record(tx, log, {
      resource: "purchase",
      action: "purchase.cancelled",
      id,
      before: order,
      after,
    });
    return after;
  });
}
