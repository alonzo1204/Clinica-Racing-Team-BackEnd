import { ConflictError } from "../../shared/errors/http.js";
export const limits = {
  purchase: 5000,
  block: 5000,
  refill: 10000,
  blocks: 64,
  segment: 1000,
} as const;
type Event = {
  ticketMode: string;
  capacity: number;
  blockSize: number | null;
  refillThreshold: number | null;
};
export function compatible(e: Event, units: number) {
  if (units > e.capacity) return false;
  if (e.ticketMode === "LEGACY") return true;
  const b = e.blockSize;
  if (
    !b ||
    e.refillThreshold === null ||
    b > limits.block ||
    units > limits.purchase
  )
    return false;
  const goal = Math.min(e.capacity, units + e.refillThreshold + 1);
  const blocks = Math.ceil(goal / b);
  return (
    blocks <= limits.blocks && Math.min(e.capacity, blocks * b) <= limits.refill
  );
}
export function requireCompatible(e: Event, units: number) {
  if (!compatible(e, units)) throw new ConflictError();
}
