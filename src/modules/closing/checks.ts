import type { Store } from "../identity/store.js";
import { capacity } from "../purchases/orders.js";
import { ConflictError } from "../../shared/errors/http.js";
export async function balances(tx: Store, id: string, at: Date) {
  const { reserved, committed } = await capacity(tx, id, at);
  const row = await tx.one<{
    issues: number;
    pending: number;
    unissued: number;
    confirmed: number;
    issued: number;
    invalid: number;
  }>(
    `WITH sales AS (
SELECT p.id,p.units,p.status,r.committed_at,a.id approval,t.status attempt,m.status movement,
h.units rights,h.emitted,(SELECT count(*) FROM raffle_tickets x WHERE x.purchase_id=p.id AND x.status='ASSIGNED') tickets,e.ticket_mode mode
FROM purchases p JOIN raffle_events e ON e.id=p.event_id LEFT JOIN purchase_reservations r ON r.purchase_id=p.id
LEFT JOIN payment_approvals a ON a.purchase_id=p.id LEFT JOIN payment_attempts t ON t.id=a.attempt_id LEFT JOIN payment_movements m ON m.id=a.movement_id
LEFT JOIN ticket_entitlements h ON h.purchase_id=p.id WHERE p.event_id=$1)
SELECT (SELECT count(*)::int FROM payment_reconciliation_cases c JOIN payment_movements m ON m.id=c.movement_id
 WHERE c.status<>'RESOLVED' AND (EXISTS(SELECT FROM sales s WHERE s.id=c.purchase_id) OR
 (c.purchase_id IS NULL AND EXISTS(SELECT FROM payment_attempts a WHERE a.event_id=$1 AND upper(a.reference)=m.reference
 AND a.destination_snapshot->>'type'=m.channel AND upper(trim(a.destination_snapshot->>'destination'))=m.destination)))) issues,
(SELECT count(*)::int FROM payment_attempts WHERE event_id=$1 AND status IN ('SUBMITTED','UNDER_REVIEW')) pending,
coalesce(sum(rights-emitted),0)::int unissued,coalesce(sum(units) FILTER(WHERE status='CONFIRMED'),0)::int confirmed,coalesce(sum(tickets),0)::int issued,
count(*) FILTER(WHERE CASE WHEN status='CONFIRMED' THEN approval IS NULL OR committed_at IS NULL OR attempt IS DISTINCT FROM 'APPROVED' OR movement IS DISTINCT FROM 'CONSUMED' OR
CASE WHEN mode='LEGACY' THEN rights IS DISTINCT FROM units OR emitted IS DISTINCT FROM tickets ELSE tickets<>units OR rights IS NOT NULL END
ELSE approval IS NOT NULL OR committed_at IS NOT NULL OR tickets<>0 OR rights IS NOT NULL OR status='UNDER_REVIEW' END)::int invalid FROM sales`,
    id,
  );
  return { reserved, committed, ...row! };
}
export async function reconciled(
  tx: Store,
  id: string,
  at: Date,
  freeze = false,
) {
  const b = await balances(tx, id, at);
  if (
    b.reserved ||
    b.pending ||
    b.issues ||
    b.invalid ||
    !b.confirmed ||
    b.confirmed !== b.committed ||
    (freeze && (b.unissued || b.issued !== b.confirmed))
  )
    throw new ConflictError();
  return b;
}
