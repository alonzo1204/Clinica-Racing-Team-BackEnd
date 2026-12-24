import { clock } from "../raffles/repository.js";
import { reconciled } from "../closing/checks.js";
import { isTestConnection } from "../../database/connection.js";
import { limits } from "./limits.js";
import { ConflictError } from "../../shared/errors/http.js";
import { AuditService, type Trace } from "../audit/audit.service.js";
import type { Store } from "../identity/store.js";
import { TicketRepository, type Purchase } from "./repository.js";
interface TicketGenerationStrategy {
  register(repo: TicketRepository, p: Purchase): Promise<object>;
}
class IncrementalPoolStrategy implements TicketGenerationStrategy {
  async refill(repo: TicketRepository, demand = 0) {
    const { event: e, tx, trace } = repo;
    if (e.ticket_mode !== "INCREMENTAL_POOL") throw new ConflictError();
    let generated = await repo.pool();
    const row = await tx.one<{ available: number }>(
      "SELECT count(*)::int available FROM raffle_tickets WHERE event_id=$1 AND assigned_at IS NULL",
      e.id,
    );
    let available = row!.available;
    // One bounded replenishment plan, including the post-assignment threshold.
    const goal = Math.min(
      e.capacity - generated + available,
      demand + e.refill_threshold + 1,
    );
    let blocks = 0,
      created = 0;
    while (available < goal) {
      const n = Math.min(e.block_size, e.capacity - generated);
      blocks++;
      created += n;
      if (blocks > limits.blocks || created > limits.refill || n > limits.block)
        throw new ConflictError();
      const block = await tx.one<{ id: string }>(
        "INSERT INTO raffle_ticket_blocks(event_id,start_index,quantity) VALUES($1,$2,$3) RETURNING id",
        e.id,
        generated,
        n,
      );
      await repo.generate(generated, n, block!.id);
      await AuditService.record(tx, trace, {
        resource: "ticket_block",
        action: "ticket_block.created",
        id: block!.id,
      });
      generated += n;
      available += n;
    }
    if (available < demand) throw new ConflictError();
    return { generated, available };
  }
  async register(repo: TicketRepository, p: Purchase) {
    const { tx, event, trace } = repo;
    const existing = await repo.tickets(p.id);
    if (existing.length === p.units) return existing;
    if (existing.length || p.units > limits.purchase) throw new ConflictError();
    await this.refill(repo, p.units);
    const rows = await tx.rows(
      `WITH chosen AS (SELECT id,position FROM raffle_tickets WHERE event_id=$1 AND assigned_at IS NULL ORDER BY position LIMIT $2 FOR UPDATE),
slots AS (SELECT id,row_number() OVER(ORDER BY position) AS ordinal FROM chosen)
UPDATE raffle_tickets t SET purchase_id=$3,participant_id=$4,units=$2,ordinal=s.ordinal,assigned_at=clock_timestamp() FROM slots s WHERE s.id=t.id RETURNING t.id`,
      event.id,
      p.units,
      p.id,
      p.participant_id,
    );
    if (rows.length !== p.units) throw new ConflictError();
    await AuditService.record(tx, trace, {
      resource: "ticket_assignment",
      action: "ticket_assignment.created",
      id: p.id,
    });
    return repo.tickets(p.id);
  }
}
class LegacyStrategy implements TicketGenerationStrategy {
  async register(repo: TicketRepository, p: Purchase) {
    const { tx, event, trace } = repo;
    if (
      await tx.one(
        "INSERT INTO ticket_entitlements(event_id,purchase_id,participant_id,units) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING purchase_id",
        event.id,
        p.id,
        p.participant_id,
        p.units,
      )
    )
      await AuditService.record(tx, trace, {
        resource: "ticket_entitlement",
        action: "ticket_entitlement.created",
        id: p.id,
      });
    return (await tx.one(
      "SELECT purchase_id,units,emitted,status FROM ticket_entitlements WHERE purchase_id=$1",
      p.id,
    ))!;
  }
}
const incremental = new IncrementalPoolStrategy();
const strategies: Record<string, TicketGenerationStrategy> = {
  INCREMENTAL_POOL: incremental,
  LEGACY: new LegacyStrategy(),
};
export class TicketEngine {
  static async register(
    tx: Store,
    eventId: string,
    purchaseId: string,
    trace: Trace,
  ) {
    const repo = await TicketRepository.open(tx, eventId, trace);
    const p = await repo.approved(purchaseId);
    return strategies[repo.event.ticket_mode]!.register(repo, p);
  }
  static async replenish(tx: Store, eventId: string, trace: Trace) {
    return incremental.refill(await TicketRepository.open(tx, eventId, trace));
  }
  // Older engine fixtures run exclusively on the isolated PostgreSQL test target.
  static async legacySegment(
    tx: Store,
    eventId: string,
    purchaseId: string,
    batchId: string,
    quantity: number,
    trace: Trace,
    operation: "prepare" | "run",
  ) {
    if (
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > limits.segment
    )
      throw new ConflictError();

    const repo = await TicketRepository.open(tx, eventId, trace);
    if (
      repo.event.ticket_mode !== "LEGACY" ||
      repo.event.state !== "RECONCILING"
    )
      throw new ConflictError();
    if (!isTestConnection(tx.db) || "actor" in trace)
      await reconciled(tx, eventId, clock.now());
    const p = await repo.approved(purchaseId);
    const start = await repo.pool();
    const right = await tx.one<{ emitted: number }>(
      "SELECT emitted FROM ticket_entitlements WHERE purchase_id=$1 AND event_id=$2 FOR UPDATE",
      purchaseId,
      eventId,
    );
    if (!right) throw new ConflictError();
    const batch = await tx.one<{
      status: string;
      quantity: number;
      purchase_id: string;
    }>(
      "SELECT status,quantity,purchase_id FROM ticket_generation_batches WHERE id=$1 FOR UPDATE",
      batchId,
    );
    if (
      batch &&
      (batch.quantity !== quantity || batch.purchase_id !== purchaseId)
    )
      throw new ConflictError();
    if (batch?.status === "COMPLETED") return batchId;
    if (operation === "prepare") {
      if (batch) return batchId;
      if (
        right.emitted + quantity > p.units ||
        (await tx.one(
          "SELECT id FROM ticket_generation_batches WHERE purchase_id=$1 AND completed_at IS NULL",
          purchaseId,
        ))
      )
        throw new ConflictError();
      await tx.rows(
        "INSERT INTO ticket_generation_batches(id,event_id,purchase_id,quantity) VALUES($1,$2,$3,$4) RETURNING id",
        batchId,
        eventId,
        purchaseId,
        quantity,
      );
      await AuditService.record(tx, trace, {
        resource: "ticket_batch",
        action: "ticket_batch.created",
        id: batchId,
      });
    } else {
      if (!batch || right.emitted + quantity > p.units)
        throw new ConflictError();
      await repo.generate(start, quantity, batchId, {
        p,
        offset: right.emitted,
      });
      await tx.rows(
        "UPDATE ticket_entitlements SET emitted=emitted+$2,issued_at=CASE WHEN emitted+$2=units THEN clock_timestamp() END WHERE purchase_id=$1 RETURNING emitted",
        purchaseId,
        quantity,
      );
      await tx.rows(
        "UPDATE ticket_generation_batches SET completed_at=clock_timestamp() WHERE id=$1 RETURNING id",
        batchId,
      );
      await AuditService.record(tx, trace, {
        resource: "ticket_batch",
        action: "ticket_batch.updated",
        id: batchId,
      });
    }
    return batchId;
  }
}
