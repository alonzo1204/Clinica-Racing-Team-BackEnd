import { randomInt } from "node:crypto";
import { ConflictError } from "../../shared/errors/http.js";
import { AuditService, type Trace } from "../audit/audit.service.js";
import type { Store } from "../identity/store.js";
import { capacity, lockEvent, lockOrder } from "../purchases/orders.js";

export type Purchase = { id: string; participant_id: string; units: number };
type Settings = {
  id: string;
  capacity: number;
  ticket_mode: "LEGACY" | "INCREMENTAL_POOL";
  number_from: number;
  number_to: number;
  width: number;
  block_size: number;
  refill_threshold: number;
  state: string;
};
export class TicketRepository {
  private constructor(
    readonly tx: Store,
    readonly event: Settings,
    readonly trace: Trace,
  ) {}
  static async open(tx: Store, id: string, trace: Trace) {
    if (!tx.transaction) throw Error("Ticket transaction required");
    const { at } = await lockEvent(tx, id);
    const e = await tx.one<Settings>(
      `SELECT *,coalesce(ticket_width,length(number_to::text)) AS width FROM raffle_events WHERE id=$1 AND archived_at IS NULL AND state IN ('SCHEDULED','OPEN','PAUSED','SALES_CLOSED','RECONCILING')`,
      id,
    );
    if (!e) throw new ConflictError();
    const { reserved, committed } = await capacity(tx, id, at);
    if (reserved + committed > e.capacity) throw new ConflictError();
    return new TicketRepository(tx, e, trace);
  }
  async approved(id: string) {
    const event = this.event.id;
    if (
      !(await this.tx.one(
        "SELECT id FROM purchases WHERE id=$1 AND event_id=$2",
        id,
        event,
      ))
    )
      throw new ConflictError();
    await lockOrder(this.tx, id);
    const p = await this.tx.one<Purchase>(
      `SELECT p.id,p.participant_id,p.units FROM purchases p JOIN purchase_reservations r ON r.purchase_id=p.id
JOIN payment_attempts a ON a.purchase_id=p.id WHERE p.id=$1 AND p.event_id=$2 AND p.status='CONFIRMED' AND r.committed_at IS NOT NULL AND r.released_at IS NULL AND a.status='APPROVED' FOR UPDATE OF r,a`,
      id,
      event,
    );
    if (!p) throw new ConflictError();
    return p;
  }
  async pool() {
    const id = this.event.id;
    if (
      await this.tx.one(
        "INSERT INTO raffle_ticket_pools(event_id) VALUES($1) ON CONFLICT DO NOTHING RETURNING event_id",
        id,
      )
    )
      await AuditService.record(this.tx, this.trace, {
        resource: "ticket_pool",
        id,
        action: "ticket_pool.created",
      });
    return (await this.tx.one<{ generated: number }>(
      "SELECT generated FROM raffle_ticket_pools WHERE event_id=$1 FOR UPDATE",
      id,
    ))!.generated;
  }
  tickets(id: string) {
    return this.tx.rows<{ id: string; code: string }>(
      "SELECT id,code FROM raffle_tickets WHERE purchase_id=$1 AND event_id=$2 ORDER BY ordinal",
      id,
      this.event.id,
    );
  }
  // Sparse Fisher-Yates. Prefetch only the touched slots for this chunk.
  private async draw(start: number, n: number) {
    const { id, number_from, number_to, width } = this.event;
    const pairs = Array.from(
      { length: n },
      (_, i) =>
        [start + i, randomInt(start + i, number_to - number_from + 1)] as const,
    );
    const slots = pairs.flat();
    const rows = await this.tx.rows<{ pos: number; value: number }>(
      "SELECT pos,value FROM ticket_swaps WHERE event_id=$1 AND pos=ANY($2::int[])",
      id,
      slots,
    );
    const map = new Map(rows.map((r) => [r.pos, r.value]));
    const values = pairs.map(([pos, pick]) => {
      const number = number_from + (map.get(pick) ?? pick);
      map.set(pick, map.get(pos) ?? pos);
      map.delete(pos);
      return {
        position: pos,
        number,
        code: String(number).padStart(width, "0"),
      };
    });
    await this.tx.rows(
      "DELETE FROM ticket_swaps WHERE event_id=$1 AND pos>=$2 AND pos<$3 RETURNING pos",
      id,
      start,
      start + n,
    );
    if (map.size)
      await this.tx.rows(
        `INSERT INTO ticket_swaps SELECT $1, pos,value FROM unnest($2::int[],$3::int[]) AS s(pos,value) ON CONFLICT(event_id,pos) DO UPDATE SET value=excluded.value RETURNING pos`,
        id,
        [...map.keys()],
        [...map.values()],
      );
    return JSON.stringify(values);
  }
  async generate(
    start: number,
    n: number,
    source: string,
    legacy?: { p: Purchase; offset: number },
  ) {
    const id = this.event.id;
    if (n < 1 || start + n > this.event.capacity) throw new ConflictError();
    for (let i = 0; i < n; i += 500) {
      const chunk = await this.draw(start + i, Math.min(n - i, 500));
      await this.tx.rows(
        `INSERT INTO raffle_tickets(event_id,position,number,code,block_id,batch_id,purchase_id,participant_id,units,ordinal,assigned_at)
SELECT $1,position,number,code,$3,$4,$5,$6,$7,position-$8::int+$9::int+1,CASE WHEN $5::uuid IS NOT NULL THEN clock_timestamp() END
FROM jsonb_to_recordset($2::jsonb) AS t(position int,number int,code text) RETURNING id`,
        id,
        chunk,
        legacy ? null : source,
        legacy ? source : null,
        legacy?.p.id ?? null,
        legacy?.p.participant_id ?? null,
        legacy?.p.units ?? null,
        start,
        legacy?.offset ?? null,
      );
    }
    await this.tx.rows(
      "UPDATE raffle_ticket_pools SET generated=$2 WHERE event_id=$1 RETURNING generated",
      id,
      start + n,
    );
  }
}
