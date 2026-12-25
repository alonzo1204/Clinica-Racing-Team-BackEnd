import { z } from "zod";
import { Store } from "../identity/store.js";
import type { MediaService } from "../media/media.service.js";
import type { Trace } from "../audit/audit.service.js";
import { ConflictError } from "../../shared/errors/http.js";
import { clock, eventById } from "../raffles/repository.js";
import { applyLifecycle } from "../raffles/editor.js";
import { expireLocked, lockEvent } from "../purchases/orders.js";
import { TicketEngine } from "../tickets/engine.js";
import { limits } from "../tickets/limits.js";
import { reconciled } from "../closing/checks.js";
import {
  consumeEvents,
  dispatch,
  legacyReady,
  recoverInterrupted,
  type Adapter,
} from "../delivery/processor.js";
import { reconcilePending } from "../finance/auto.js";
import type { OcrEngine } from "../ocr/engine.js";
import { extractPending } from "../ocr/service.js";
import { processInbox, recoverInbox } from "../providers/inbox.js";
import { defaultProviders, type Providers } from "../providers/provider.js";
import { detect, raise } from "./incidents.js";
import { fence, type Lease } from "./repository.js";
export type Effects = Record<string, number>;
export type Context = {
  store: Store;
  lease: Lease;
  requestId: string;
  signal: AbortSignal;
  media?: MediaService;
  providers?: Providers;
  ocr?: OcrEngine;
  email?: Adapter;
};
export type Handler = (ctx: Context) => Promise<Effects>;
// Services that open their own transactions receive a store that fences each one.
class FencedStore extends Store {
  constructor(private ctx: Context) {
    super(ctx.store.db);
  }
  override atomic<T>(work: (tx: Store) => Promise<T>) {
    return guarded(this.ctx, work);
  }
}
// Every business transaction opened by a handler is fenced on the live lease.
function guarded<T>(ctx: Context, work: (tx: Store) => Promise<T>) {
  return ctx.store.atomic(async (tx) => {
    await fence(tx, ctx.lease);
    const result = await work(tx);
    await fence(tx, ctx.lease);
    return result;
  });
}
type Process = Extract<Trace, { process: string }>["process"];
const trace = (ctx: Context, process: Process): Trace => ({
  process,
  requestId: ctx.requestId,
});
const payload = z.strictObject({
  eventId: z.uuid().optional(),
  purchaseId: z.uuid().optional(),
  batchId: z.uuid().optional(),
  quantity: z.int().min(1).max(limits.segment).optional(),
  authorization: z
    .string()
    .trim()
    .min(3)
    .max(160)
    .regex(/^[^<>@]+$/)
    .optional(),
});
export type Payload = z.infer<typeof payload>;
export const payloadSchema = payload;
// Scheduled opening and closing reuse the raffles lifecycle rules unchanged.
async function lifecycle(ctx: Context, op: "open" | "close"): Promise<Effects> {
  const at = clock.now();
  const candidates = await ctx.store.rows<{ id: string }>(
    op === "open"
      ? `SELECT e.id FROM raffle_events e JOIN raffle_status($1) s ON s.event_id=e.id
 WHERE e.state='SCHEDULED' AND e.archived_at IS NULL AND s.visible AND e.opens_at<=$1 AND e.closes_at>$1
 ORDER BY e.opens_at,e.id LIMIT $2`
      : `SELECT e.id FROM raffle_events e WHERE e.state IN ('OPEN','PAUSED','SCHEDULED') AND e.archived_at IS NULL
 AND e.closes_at<=$1 ORDER BY e.closes_at,e.id LIMIT $2`,
    at,
    ctx.lease.job.batch_size,
  );
  let changed = 0,
    skipped = 0;
  for (const { id } of candidates) {
    ctx.signal.throwIfAborted();
    try {
      await guarded(ctx, async (tx) => {
        await lockEvent(tx, id);
        const row = await eventById(tx, id, at);
        await applyLifecycle(tx, row, op, at, trace(ctx, "automation.worker"));
      });
      changed++;
    } catch (e) {
      if (!(e instanceof ConflictError)) throw e;
      skipped++;
    }
  }
  return { candidates: candidates.length, changed, skipped };
}
// Evidence under review keeps its reservation. Expiry never touches it.
async function expireReservations(ctx: Context): Promise<Effects> {
  const at = clock.now();
  const events = await ctx.store.rows<{ id: string }>(
    `SELECT DISTINCT p.event_id id FROM purchases p
 WHERE p.status IN ('PENDING_PAYMENT','PAYMENT_REJECTED') AND p.expires_at<=$1
 AND NOT EXISTS(SELECT FROM payment_attempts t WHERE t.purchase_id=p.id AND t.status IN ('SUBMITTED','UNDER_REVIEW','APPROVED'))
 ORDER BY p.event_id LIMIT $2`,
    at,
    ctx.lease.job.batch_size,
  );
  let released = 0;
  for (const { id } of events) {
    ctx.signal.throwIfAborted();
    released += await guarded(ctx, async (tx) => {
      await lockEvent(tx, id);
      return expireLocked(tx, id, at, ctx.requestId);
    });
  }
  return { events: events.length, released };
}
// Replenishment stays inside the configured block and capacity limits.
async function refillPool(ctx: Context): Promise<Effects> {
  const events = await ctx.store.rows<{ id: string }>(
    `SELECT e.id FROM raffle_events e WHERE e.ticket_mode='INCREMENTAL_POOL' AND e.state IN ('OPEN','PAUSED')
 AND e.archived_at IS NULL AND NOT EXISTS(SELECT FROM raffle_snapshots s WHERE s.event_id=e.id)
 AND (SELECT count(*)::int FROM raffle_tickets t WHERE t.event_id=e.id AND t.assigned_at IS NULL)<=e.refill_threshold
 AND (SELECT count(*)::int FROM raffle_tickets t WHERE t.event_id=e.id)<e.capacity
 ORDER BY e.closes_at,e.id LIMIT $1`,
    ctx.lease.job.batch_size,
  );
  let refilled = 0,
    skipped = 0;
  for (const { id } of events) {
    ctx.signal.throwIfAborted();
    try {
      await guarded(ctx, async (tx) => {
        await lockEvent(tx, id);
        await TicketEngine.replenish(tx, id, trace(ctx, "ticket.engine"));
      });
      refilled++;
    } catch (e) {
      if (!(e instanceof ConflictError)) throw e;
      skipped++;
    }
  }
  return { events: events.length, refilled, skipped };
}
// Segmented LEGACY issuance requires a reconciled closing and an explicit
// operational authorization carried by a manual request. It never runs on a schedule.
async function legacySegment(ctx: Context): Promise<Effects> {
  const v = payload.parse(ctx.lease.job.payload);
  if (
    ctx.lease.job.origin === "SCHEDULER" ||
    !v.eventId ||
    !v.purchaseId ||
    !v.batchId ||
    !v.quantity ||
    !v.authorization
  )
    throw new ConflictError();
  const at = clock.now();
  await guarded(ctx, async (tx) => {
    await lockEvent(tx, v.eventId!);
    await reconciled(tx, v.eventId!, at);
    for (const op of ["prepare", "run"] as const)
      await TicketEngine.legacySegment(
        tx,
        v.eventId!,
        v.purchaseId!,
        v.batchId!,
        v.quantity!,
        trace(ctx, "ticket.engine"),
        op,
      );
    await legacyReady(tx, v.purchaseId!);
  });
  return { segments: 1, units: v.quantity };
}
export const handlers: Record<string, Handler> = {
  "raffle.open": (ctx) => lifecycle(ctx, "open"),
  "raffle.close": (ctx) => lifecycle(ctx, "close"),
  "purchase.expire": expireReservations,
  "ticket.refill": refillPool,
  "ticket.legacy": legacySegment,
  "delivery.events": async (ctx) => ({
    processed: await consumeEvents(
      new FencedStore(ctx),
      ctx.lease.job.batch_size,
    ),
  }),
  // Without an enabled provider the dispatcher only records the disabled
  // outcome and never contacts an external service.
  "delivery.dispatch": async (ctx) => ({
    attempted: await dispatch(
      new FencedStore(ctx),
      ctx.email,
      ctx.lease.job.batch_size,
    ),
  }),
  "delivery.recover": async (ctx) => ({
    uncertain: await recoverInterrupted(
      new FencedStore(ctx),
      ctx.lease.job.batch_size,
    ),
  }),
  "integrity.audit": async (ctx) => {
    const findings = await detect(ctx.store, ctx.lease.job.batch_size);
    for (const f of findings) {
      ctx.signal.throwIfAborted();
      await guarded(ctx, (tx) =>
        raise(
          tx,
          trace(ctx, "automation.worker"),
          f.kind,
          f.reference,
          f.severity,
          f.detail,
        ),
      );
    }
    return { findings: findings.length };
  },
  "media.integrity": async (ctx) => {
    if (!ctx.media) throw new ConflictError();
    const { checked, broken } = await ctx.media.verify(
      ctx.lease.job.batch_size,
      new FencedStore(ctx),
    );
    return { checked, broken };
  },
};
Object.assign(handlers, {
  "provider.inbox": (ctx) =>
    processInbox(
      new FencedStore(ctx),
      ctx.providers ?? defaultProviders,
      ctx.lease.job.batch_size,
      ctx.signal,
    ),
  "provider.recover": async (ctx) => ({
    requeued: await recoverInbox(
      new FencedStore(ctx),
      ctx.lease.job.batch_size,
    ),
  }),
  // Without a configured engine only the image fingerprints are computed.
  "evidence.extract": async (ctx) => {
    if (!ctx.media) throw new ConflictError();
    return extractPending(
      new FencedStore(ctx),
      ctx.media,
      ctx.ocr,
      ctx.lease.job.batch_size,
      ctx.signal,
    );
  },
  "payment.reconcile": (ctx) =>
    reconcilePending(
      new FencedStore(ctx),
      ctx.lease.job.batch_size,
      ctx.signal,
    ),
} satisfies Record<string, Handler>);
export const handlerCodes = Object.keys(handlers);
