import type { Store } from "../identity/store.js";
import type { Movement } from "./movements.js";
import type { Order } from "../purchases/orders.js";
import { capacity } from "../purchases/orders.js";
import { compatible } from "../tickets/limits.js";
export type Attempt = {
  id: string;
  status: string;
  version: number;
  checksum: string;
  available: boolean;
  method_id: string;
  reference: string;
  operation_at: Date;
  submitted_at: Date;
  destination_snapshot: { type: string; destination: string };
};
export type Event = {
  state: string;
  ticketMode: string;
  capacity: number;
  blockSize: number | null;
  refillThreshold: number | null;
  closes_at: Date;
  archived_at: Date | null;
};
export async function evaluate(
  tx: Store,
  e: Event,
  p: Order,
  a: Attempt,
  m: Movement,
  at: Date,
  released: boolean,
  // Manual review only. 0 keeps the exact match.
  toleranceMs = 0,
) {
  if (
    m.status === "CONSUMED" ||
    p.status === "CONFIRMED" ||
    a.status === "APPROVED"
  )
    return "DUPLICATE";
  if (m.verification !== "VERIFIED" || !a.available) return "UNMATCHED";
  if (p.currency !== m.currency || p.total !== m.amount)
    return "AMOUNT_MISMATCH";
  if (
    a.method_id !== m.method_id ||
    m.channel !== a.destination_snapshot.type ||
    m.destination !== a.destination_snapshot.destination.trim().toUpperCase()
  )
    return "DESTINATION_MISMATCH";
  if (a.reference.toUpperCase() !== m.reference) return "UNMATCHED";
  const { reserved, committed } = await capacity(tx, p.eventId, at);
  if (
    committed + reserved > e.capacity ||
    ((released || p.status !== "UNDER_REVIEW") &&
      committed + reserved + p.units > e.capacity) ||
    !compatible(e, p.units)
  )
    return "CAPACITY_CONFLICT";
  if (
    released ||
    p.status !== "UNDER_REVIEW" ||
    !["SUBMITTED", "UNDER_REVIEW"].includes(a.status) ||
    e.archived_at ||
    !["OPEN", "PAUSED", "SALES_CLOSED", "RECONCILING"].includes(e.state) ||
    m.operation_at >= e.closes_at ||
    m.operation_at >= p.expiresAt ||
    m.operation_at > a.submitted_at
  )
    return "LATE_PAYMENT";
  if (
    Math.abs(+m.operation_at - +a.operation_at) > toleranceMs ||
    !(await tx.one(
      "SELECT id FROM purchases WHERE id=$1 AND accepted_at<=$2",
      p.id,
      new Date(+m.operation_at + toleranceMs),
    ))
  )
    return "UNMATCHED";
  if (
    await tx.one(
      "SELECT id FROM payment_approvals WHERE receipt_checksum=$1 OR (reference=$2 AND channel=$3 AND destination=$4)",
      a.checksum,
      m.reference,
      m.channel,
      m.destination,
    )
  )
    return "DUPLICATE";
  if (
    (await tx.one(
      `SELECT id FROM payment_movements WHERE reference=$1 AND channel=$2 AND destination=$3 AND id<>$4 AND status<>'VOIDED'`,
      m.reference,
      m.channel,
      m.destination,
      m.id,
    )) ||
    // The same transfer typed twice with another spelling of the account.
    (await tx.one(
      "SELECT id FROM payment_movements WHERE reference=$1 AND amount=$2 AND currency=$3 AND operation_at=$4 AND id<>$5 AND status<>'VOIDED'",
      m.reference,
      m.amount,
      m.currency,
      m.operation_at,
      m.id,
    )) ||
    (await tx.one(
      `SELECT t.id FROM payment_attempts t JOIN media_assets f ON f.id=t.receipt_id WHERE t.id<>$1 AND f.purpose='receipt' AND ((f.checksum=$2 AND NOT(t.status='REJECTED' AND t.purchase_id=$6)) OR (upper(t.reference)=$3 AND t.destination_snapshot->>'type'=$4 AND upper(trim(t.destination_snapshot->>'destination'))=$5 AND t.status<>'REJECTED')) LIMIT 1`,
      a.id,
      a.checksum,
      m.reference,
      m.channel,
      m.destination,
      p.id,
    ))
  )
    return "AMBIGUOUS";
  return "MATCHED";
}
