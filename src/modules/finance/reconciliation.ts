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
    +m.operation_at !== +a.operation_at ||
    !(await tx.one(
      "SELECT id FROM purchases WHERE id=$1 AND accepted_at<=$2",
      p.id,
      m.operation_at,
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
      `SELECT id FROM payment_movements WHERE reference=$1 AND channel=$2 AND destination=$3 AND id<>$4`,
      m.reference,
      m.channel,
      m.destination,
      m.id,
    )) ||
    (await tx.one(
      `SELECT t.id FROM payment_attempts t JOIN media_assets f ON f.id=t.receipt_id WHERE t.id<>$1 AND f.purpose='receipt' AND (f.checksum=$2 OR (upper(t.reference)=$3 AND t.destination_snapshot->>'type'=$4 AND upper(trim(t.destination_snapshot->>'destination'))=$5 AND t.status<>'REJECTED')) LIMIT 1`,
      a.id,
      a.checksum,
      m.reference,
      m.channel,
      m.destination,
    ))
  )
    return "AMBIGUOUS";
  return "MATCHED";
}
