import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  TooManyRequestsError,
} from "../../shared/errors/http.js";
import type { Store } from "../identity/store.js";
import { opaque, digest } from "../identity/secrets.js";
import { AuditService } from "../audit/audit.service.js";
import { render } from "./templates.js";
import type { Principal, CustomerIdentity } from "../purchases/identity.js";
import { detail } from "../purchases/orders.js";
import { retryOnDeadlock } from "../../shared/retry.js";
import type { Channel, Context } from "../verification/provider.js";

type Recovery = { code: string; channel: Channel };
const trace = (requestId: string) => ({
  process: "delivery.private" as const,
  requestId,
});
async function historical(tx: Store, v: Recovery, ip: string, lock = false) {
  const p = await tx.one<{
    id: string;
    email: string;
    phone: string | null;
    name: string | null;
  }>(
    `SELECT p.id,c.email,c.phone,(SELECT name FROM business_settings) AS name FROM purchases p JOIN customers c ON c.id=p.customer_id WHERE p.code=$1 AND p.guest_id IS NOT NULL AND p.account_customer_id IS NULL` +
      (lock ? " FOR UPDATE OF p" : ""),
    v.code,
  );
  if (!p) return;
  const destination = v.channel === "SMS_OTP" ? p.phone : p.email;
  if (!destination) return;
  const context: Context = {
    purpose: "GUEST_TICKET_ACCESS",
    channel: v.channel,
    ip,
    subject: "ticket:" + p.id,
    destination,
  };
  return { id: p.id, context, name: p.name };
}
export async function requestRecovery(
  auth: CustomerIdentity,
  v: Recovery,
  ip: string,
  requestId: string,
) {
  const p = await historical(auth.store, v, ip);
  if (!p) return;
  await auth.store.atomic((tx) =>
    AuditService.record(tx, trace(requestId), {
      resource: "purchase_access",
      action: "purchase_access.requested",
      id: p.id,
    }),
  );
  await auth.verification.request(p.context, {
    version: 1,
    body: render("RECOVERY", p.name, "", ""),
  });
}
export async function exchange(
  auth: CustomerIdentity,
  v: Recovery & { proof: string },
  ip: string,
  requestId: string,
) {
  const redeem = () =>
    auth.store.atomic(async (tx) => {
      const p = await historical(tx, v, ip, true);
      if (!p || !(await auth.verification.consume(tx, p.context, v.proof)))
        return null;
      await tx.rows(
        "UPDATE purchase_access_grants SET revoked_at=clock_timestamp() WHERE purchase_id=$1 AND revoked_at IS NULL RETURNING id",
        p.id,
      );
      const token = opaque();
      const grant = await tx.one<{ expiresAt: Date }>(
        `INSERT INTO purchase_access_grants(purchase_id,token_digest,expires_at) VALUES($1,$2,clock_timestamp()+interval '15 minutes') RETURNING expires_at AS "expiresAt"`,
        p.id,
        digest(token),
      );
      await AuditService.record(tx, trace(requestId), {
        resource: "purchase_access",
        action: "purchase_access.created",
        id: p.id,
      });
      return { purchaseId: p.id, token, expiresAt: grant!.expiresAt };
    });
  const result = await retryOnDeadlock(redeem);
  // A rejected challenge must commit the failed attempt counter.
  if (!result) throw new UnauthorizedError();
  return result;
}
async function owned(
  tx: Store,
  principal: Principal | null,
  id: string,
  header?: string,
) {
  if (header?.startsWith("Purchase ")) {
    const token = header.slice(9);
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new UnauthorizedError();
    const grant = await tx.one(
      `SELECT g.id FROM purchase_access_grants g JOIN purchases p ON p.id=g.purchase_id WHERE g.token_digest=$1 AND g.purchase_id=$2 AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp() AND p.account_customer_id IS NULL AND p.guest_id IS NOT NULL FOR SHARE OF g`,
      digest(token),
      id,
    );
    if (!grant) throw new NotFoundError();
    return detail(tx, id);
  }
  if (!principal) throw new UnauthorizedError();
  return detail(tx, id, principal);
}
export async function participation(
  auth: CustomerIdentity,
  id: string,
  header: string | undefined,
  page: number,
  pageSize: number,
) {
  const principal = header?.startsWith("Purchase ")
    ? null
    : await auth.principal(header);
  return auth.store.atomic(async (tx) => {
    await tx.rows("SELECT id FROM purchases WHERE id=$1 FOR SHARE", id);
    const p = await owned(tx, principal, id, header);
    const info = await tx.one<{ confirmedAt: Date | null }>(
      `SELECT e.id AS "eventId",e.name AS event,e.ticket_mode AS "ticketMode",a.created_at AS "confirmedAt",a.amount::text AS "confirmedAmount",h.units-h.emitted AS "legacyPending",
coalesce((SELECT status FROM notification_deliveries WHERE purchase_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1),(SELECT status FROM domain_events WHERE purchase_id=$1 AND kind='PURCHASE_CONFIRMED' AND status='PENDING')) AS "deliveryStatus"
FROM raffle_events e LEFT JOIN payment_approvals a ON a.event_id=e.id AND a.purchase_id=$1 LEFT JOIN ticket_entitlements h ON h.purchase_id=a.purchase_id WHERE e.id=$2`,
      id,
      p.eventId,
    );
    const confirmed = p.status === "CONFIRMED" && !!info?.confirmedAt;
    const tickets = confirmed
      ? await tx.rows(
          "SELECT id,code FROM raffle_tickets WHERE purchase_id=$1 AND status='ASSIGNED' ORDER BY ordinal LIMIT $2 OFFSET $3",
          id,
          pageSize,
          (page - 1) * pageSize,
        )
      : [];
    return {
      purchaseId: id,
      status: p.status,
      units: p.units,
      currency: p.currency,
      ...info,
      page,
      pageSize,
      tickets,
    };
  });
}
export async function changeAccess(
  auth: CustomerIdentity,
  id: string,
  header: string | undefined,
  requestId: string,
  key?: string,
) {
  const principal = header?.startsWith("Purchase ")
    ? null
    : await auth.principal(header);
  return auth.store.atomic(async (tx) => {
    await tx.rows("SELECT id FROM purchases WHERE id=$1 FOR UPDATE", id);
    const p = await owned(tx, principal, id, header);
    if (!key) {
      await tx.rows(
        "UPDATE purchase_access_grants SET revoked_at=clock_timestamp() WHERE purchase_id=$1 AND revoked_at IS NULL RETURNING id",
        id,
      );
      await auth.verification.revoke(tx, "ticket:" + id, "GUEST_TICKET_ACCESS");
      await AuditService.record(tx, trace(requestId), {
        resource: "purchase_access",
        action: "purchase_access.revoked",
        id,
      });
      return;
    }
    if (p.status !== "CONFIRMED") throw new ConflictError();
    const dedup = "resend:" + id + ":" + key;
    if (
      await tx.one(
        "SELECT id FROM notification_deliveries WHERE dedup_key=$1",
        dedup,
      )
    )
      return;
    if (
      await tx.one(
        "SELECT id FROM notification_deliveries WHERE purchase_id=$1 AND kind='RESEND' AND created_at>clock_timestamp()-interval '5 minutes'",
        id,
      )
    )
      throw new TooManyRequestsError();
    const saved = await tx.one<{ id: string }>(
      "INSERT INTO notification_deliveries(domain_event_id,purchase_id,kind,dedup_key) SELECT id,purchase_id,'RESEND',$2 FROM domain_events WHERE purchase_id=$1 AND kind='PURCHASE_CONFIRMED' RETURNING id",
      id,
      dedup,
    );
    if (!saved) throw new ConflictError();
    await AuditService.record(tx, trace(requestId), {
      resource: "notification_delivery",
      action: "notification_delivery.created",
      id: saved.id,
    });
  });
}
