import { compatible, requireCompatible } from "../tickets/limits.js";
import type { z } from "zod";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../../shared/errors/http.js";
import { authorize } from "../identity/accounts.js";
import type { Actor } from "../identity/sessions.js";
import type { Store } from "../identity/store.js";
import { AuditService } from "../audit/audit.service.js";
import { MediaService } from "../media/media.service.js";
import { clock, eventById, events, single } from "../raffles/repository.js";
import { methods, type methodQuery, type policy } from "./schema.js";
export type Method = z.infer<typeof methods> & {
  id: string;
  active: boolean;
  version: number;
};
const fields =
  'm.id,m.name,m.kind AS type,m.currency,m.holder,m.destination,m.instructions,m.qr_id AS "qrId",m.position';
export async function listMethods(
  tx: Store,
  q: z.infer<typeof methodQuery>,
  id?: string,
) {
  const rows = await tx.rows<Method>(
    `SELECT ${fields},m.active,m.version FROM payment_methods m WHERE ($1::uuid IS NULL OR m.id=$1) AND ($2::text IS NULL OR m.currency=$2) AND ($3::boolean IS NULL OR m.active=$3) ORDER BY m.position,m.id LIMIT $4 OFFSET $5`,
    id ?? null,
    q.currency ?? null,
    q.active ?? null,
    q.pageSize,
    (q.page - 1) * q.pageSize,
  );
  if (id && !rows.length) throw new NotFoundError();
  return rows;
}
export async function saveMethod(
  store: Store,
  a: Actor,
  requestId: string,
  body: Record<string, unknown>,
  id?: string,
  active?: boolean,
) {
  return store.atomic(async (tx) => {
    await authorize(tx, a, "payment.method.manage", true);
    if (id)
      await tx.rows(
        "SELECT id FROM payment_methods WHERE id=$1 FOR UPDATE",
        id,
      );
    const prior = id ? (await listMethods(tx, single, id))[0] : undefined;
    const { version, ...changes } = body;
    if (prior && version !== prior.version) throw new ConflictError();
    const base = Object.fromEntries(
      Object.entries(prior ?? {}).filter(([k]) =>
        Object.hasOwn(methods.shape, k),
      ),
    );
    const parsed = methods.safeParse({ ...base, ...changes });
    if (!parsed.success) throw new ValidationError();
    const m = parsed.data;
    if (
      id &&
      active === undefined &&
      (await tx.one(
        "SELECT FROM raffle_payment_methods WHERE method_id=$1",
        id,
      ))
    )
      throw new ConflictError();
    if (m.qrId && active !== false)
      await MediaService.lockPublic(tx, [m.qrId], ["payment_qr"]);
    const args = [
      m.name,
      m.type,
      m.currency,
      m.holder,
      m.destination,
      m.instructions,
      m.qrId,
      m.position,
    ];
    const row = id
      ? await tx.one<{ id: string }>(
          `UPDATE payment_methods SET name=$1,kind=$2,currency=$3,holder=$4,destination=$5,instructions=$6,qr_id=$7,position=$8,active=$9,version=version+1,updated_at=clock_timestamp() WHERE id=$10 RETURNING id`,
          ...args,
          active ?? prior!.active,
          id,
        )
      : await tx.one<{ id: string }>(
          "INSERT INTO payment_methods(name,kind,currency,holder,destination,instructions,qr_id,position) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
          ...args,
        );
    const [after] = await listMethods(tx, single, row!.id);
    await AuditService.record(
      tx,
      { actor: a.admin, requestId },
      {
        resource: "payment_method",
        id: row!.id,
        action: id ? "payment_method.updated" : "payment_method.created",
        before: prior,
        after,
        fields: active === undefined ? Object.keys(changes) : ["active"],
      },
    );
    return after;
  });
}
export type Policy = Omit<
  z.infer<typeof policy>,
  "eventVersion" | "methodIds"
> & { version: number };
export function readPolicy(tx: Store, id: string) {
  return tx.one<Policy>(
    `SELECT version,min_units AS "minUnits",max_units AS "maxUnits",duration_minutes AS "durationMinutes",active_limit AS "activeLimit",expiry_policy AS "expiryPolicy",require_phone AS "requirePhone",require_document AS "requireDocument" FROM purchase_policies WHERE event_id=$1`,
    id,
  );
}
export function enabled(
  tx: Store,
  eventId: string,
  currency: string,
  lock = false,
) {
  return tx.rows<Omit<Method, "active" | "version">>(
    `SELECT ${fields} FROM raffle_payment_methods j JOIN payment_methods m ON m.id=j.method_id WHERE j.event_id=$1 AND m.active AND m.currency=$2
 AND (m.qr_id IS NULL OR EXISTS(SELECT FROM media_assets a WHERE a.id=m.qr_id AND a.purpose='payment_qr' AND a.status='available' AND a.visibility='public'))
 ORDER BY m.position,m.id ${lock ? "FOR SHARE OF m" : ""}`,
    eventId,
    currency,
  );
}
export async function configuration(tx: Store, id: string) {
  const e = await eventById(tx, id, clock.now());
  const policy = await readPolicy(tx, id);
  const ids = await tx.rows<{ method_id: string }>(
    "SELECT method_id FROM raffle_payment_methods WHERE event_id=$1 ORDER BY method_id",
    id,
  );
  return {
    eventVersion: e.version,
    policy: policy ?? null,
    methodIds: ids.map((x) => x.method_id),
  };
}
export async function configure(
  store: Store,
  a: Actor,
  requestId: string,
  id: string,
  v: z.infer<typeof policy>,
) {
  return store.atomic(async (tx) => {
    await authorize(tx, a, "payment.method.manage", true);
    await authorize(tx, a, "event.manage");
    await tx.rows("SELECT id FROM raffle_events WHERE id=$1 FOR UPDATE", id);
    const e = await eventById(tx, id, clock.now());
    if (
      e.version !== v.eventVersion ||
      e.archivedAt ||
      !["DRAFT", "SCHEDULED", "OPEN", "PAUSED"].includes(e.effectiveState) ||
      (await tx.one("SELECT FROM purchases WHERE event_id=$1", id))
    )
      throw new ConflictError();
    if (v.maxUnits > e.capacity) throw new ValidationError();
    requireCompatible(e, v.maxUnits);
    const rows = await tx.rows(
      "SELECT id FROM payment_methods WHERE id=ANY($1::uuid[]) AND active AND currency=$2 ORDER BY id FOR SHARE",
      v.methodIds,
      e.currency,
    );
    if (rows.length !== v.methodIds.length) throw new ValidationError();
    const prior = await readPolicy(tx, id);
    await tx.rows(
      `INSERT INTO purchase_policies(event_id,min_units,max_units,duration_minutes,active_limit,expiry_policy,require_phone,require_document) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
 ON CONFLICT(event_id) DO UPDATE SET min_units=$2,max_units=$3,duration_minutes=$4,active_limit=$5,expiry_policy=$6,require_phone=$7,require_document=$8,version=purchase_policies.version+1,updated_at=clock_timestamp() RETURNING version`,
      id,
      v.minUnits,
      v.maxUnits,
      v.durationMinutes,
      v.activeLimit,
      v.expiryPolicy,
      v.requirePhone,
      v.requireDocument,
    );
    await tx.rows(
      "DELETE FROM raffle_payment_methods WHERE event_id=$1 RETURNING method_id",
      id,
    );
    await tx.rows(
      "INSERT INTO raffle_payment_methods SELECT $1,unnest($2::uuid[]) RETURNING method_id",
      id,
      v.methodIds,
    );
    await tx.rows(
      "UPDATE raffle_events SET version=version+1,updated_at=clock_timestamp(),last_action=NULL WHERE id=$1 RETURNING id",
      id,
    );
    const result = await configuration(tx, id);
    await AuditService.record(
      tx,
      { actor: a.admin, requestId },
      {
        resource: "purchase_policy",
        action: prior ? "purchase_policy.updated" : "purchase_policy.created",
        id,
        before: prior,
        after: result.policy,
        fields: Object.keys(v),
      },
    );
    return result;
  });
}
export async function publicMethods(store: Store, slug: string) {
  return store.atomic(async (tx) => {
    await tx.db.query(
      "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      { transaction: tx.transaction },
    );
    const e = (
      await events(tx, single, clock.now(), false, undefined, slug)
    )[0]!;
    const p = await readPolicy(tx, e.id);
    const items =
      p && compatible(e, p.maxUnits) && e.eligible
        ? await enabled(tx, e.id, e.currency)
        : [];
    return {
      items,
      policy: p
        ? {
            minUnits: p.minUnits,
            maxUnits: p.maxUnits,
            durationMinutes: p.durationMinutes,
            requirePhone: p.requirePhone,
            requireDocument: p.requireDocument,
          }
        : null,
    };
  });
}
