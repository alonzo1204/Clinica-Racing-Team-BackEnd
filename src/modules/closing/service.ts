import { randomInt } from "node:crypto";
import { z } from "zod";
import { ConflictError, NotFoundError } from "../../shared/errors/http.js";
import { AuditService } from "../audit/audit.service.js";
import { authorize } from "../identity/accounts.js";
import type { Actor } from "../identity/sessions.js";
import type { Store } from "../identity/store.js";
import { lockEvent, expireLocked } from "../purchases/orders.js";
import { TicketEngine } from "../tickets/engine.js";
import { limits } from "../tickets/limits.js";
import { legacyReady } from "../delivery/processor.js";
import { balances, reconciled } from "./checks.js";
import { closingStep } from "../raffles/lifecycle.js";
const base = z.strictObject({
  version: z.int().positive(),
  reason: z
    .string()
    .trim()
    .min(3)
    .max(160)
    .regex(/^[^<>@]+$/),
});
const ref = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9._/-]{1,120}$/);
export const commands = {
  reconcile: base,
  freeze: base,
  draw: base,
  legacy: base.extend({
    purchaseId: z.uuid(),
    batchId: z.uuid(),
    quantity: z.int().min(1).max(limits.segment),
  }),
  external: base.extend({
    prizeId: z.uuid(),
    source: z
      .url({ protocol: /^https$/ })
      .max(300)
      .refine((x) => {
        const u = new URL(x);
        return !u.username && !u.password && !u.search && !u.hash;
      }),
    reference: ref,
    evidence: ref,
    occurredAt: z.iso.datetime({ offset: true }),
  }),
};
type Command = keyof typeof commands;
type State = {
  state: string;
  version: number;
  winner_mode: string;
  draw_at: Date;
  capacity: number;
};
async function state(tx: Store, id: string) {
  const e = await tx.one<State>(
    "SELECT state,version,winner_mode,draw_at,capacity FROM raffle_events WHERE id=$1 AND archived_at IS NULL",
    id,
  );
  if (!e) throw new NotFoundError();
  return e;
}
async function snapshot(
  tx: Store,
  id: string,
  e: State,
  actor: string,
  at: Date,
) {
  const b = await reconciled(tx, id, at, true);
  if (b.confirmed > e.capacity) throw new ConflictError();
  const row = await tx.one<{ quantity: number }>(
    `INSERT INTO raffle_snapshots(event_id,version,quantity,hash,actor_id)
SELECT $1::uuid,$2,count(*)::int,encode(sha256(convert_to(string_agg(t.id::text||':'||t.code,',' ORDER BY t.id),'UTF8')),'hex'),$3 FROM raffle_tickets t JOIN payment_approvals a ON a.purchase_id=t.purchase_id WHERE t.event_id=$1 AND t.status='ASSIGNED' RETURNING quantity,hash`,
    id,
    e.version + 1,
    actor,
  );
  if (row?.quantity !== b.confirmed) throw new ConflictError();
  await tx.rows(
    `WITH entries AS (INSERT INTO raffle_eligible(event_id,ticket_id,ordinal) SELECT event_id,id,row_number() OVER(ORDER BY id)-1 FROM raffle_tickets WHERE event_id=$1 AND status='ASSIGNED' RETURNING 1) SELECT count(*) FROM entries`,
    id,
  );
  return row;
}
async function draw(
  tx: Store,
  id: string,
  e: State,
  actor: string,
  at: Date,
  external?: z.infer<typeof commands.external>,
) {
  if (
    at < e.draw_at ||
    e.winner_mode !== (external ? "EXTERNAL_RESULT" : "INTERNAL_DRAW")
  )
    throw new ConflictError();
  const prizes = await tx.rows<{ id: string }>(
    "SELECT id FROM raffle_prizes WHERE event_id=$1 AND archived_at IS NULL ORDER BY position,id",
    id,
  );
  if (external) {
    if (
      !prizes.some((p) => p.id === external.prizeId) ||
      Date.parse(external.occurredAt) > +at ||
      Date.parse(external.occurredAt) < +e.draw_at
    )
      throw new ConflictError();
    const result = await tx.one(
      `INSERT INTO raffle_results(event_id,prize_id,actor_id,algorithm,source,reference,evidence,occurred_at)
VALUES($1,$2,$3,'EXTERNAL_PENDING',$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id,algorithm`,
      id,
      external.prizeId,
      actor,
      external.source,
      external.reference,
      external.evidence,
      external.occurredAt,
    );
    if (!result) throw new ConflictError();
    return result;
  }
  if (prizes.length !== 1) throw new ConflictError();
  const s = await tx.one<{ quantity: number }>(
    "SELECT quantity FROM raffle_snapshots WHERE event_id=$1",
    id,
  );
  if (!s) throw new ConflictError();
  const result = await tx.one(
    `INSERT INTO raffle_results(event_id,prize_id,actor_id,algorithm,ticket_id)
SELECT event_id,$2,$3,'NODE_RANDOM_INT_V1',ticket_id FROM raffle_eligible WHERE event_id=$1 AND ordinal=$4 RETURNING id,algorithm,ticket_id`,
    id,
    prizes[0]!.id,
    actor,
    randomInt(s.quantity),
  );
  if (!result) throw new ConflictError();
  return result;
}
export async function execute(
  store: Store,
  actor: Actor,
  requestId: string,
  id: string,
  command: Command,
  input: unknown,
) {
  const v = commands[command].parse(input);
  return store.atomic(async (tx) => {
    await authorize(tx, actor, "winner.manage", true);
    const { at } = await lockEvent(tx, id);
    const e = await state(tx, id);
    if (e.version !== v.version) throw new ConflictError();
    const next = closingStep(e.state, command);
    const trace = { actor: actor.admin, requestId };
    let result: object = {};
    if (command === "reconcile") await expireLocked(tx, id, at, requestId);
    if (command === "legacy") {
      const x = commands.legacy.parse(v);
      await reconciled(tx, id, at);
      for (const op of ["prepare", "run"] as const)
        await TicketEngine.legacySegment(
          tx,
          id,
          x.purchaseId,
          x.batchId,
          x.quantity,
          trace,
          op,
        );
      await legacyReady(tx, x.purchaseId);
      result = { batchId: x.batchId };
    }
    if (command === "freeze")
      result = await snapshot(tx, id, e, actor.admin, at);
    if (command === "draw" || command === "external")
      result = await draw(
        tx,
        id,
        e,
        actor.admin,
        at,
        command === "external" ? commands.external.parse(v) : undefined,
      );
    if (next !== e.state)
      await tx.rows(
        "UPDATE raffle_events SET state=$2,version=version+1,updated_at=clock_timestamp(),last_action=$3 WHERE id=$1 RETURNING id",
        id,
        next,
        command,
      );
    const log = await tx.one<{ id: string }>(
      "INSERT INTO raffle_closing_log(event_id,actor_id,command,reason) VALUES($1,$2,$3,$4) RETURNING id",
      id,
      actor.admin,
      command,
      v.reason,
    );
    await AuditService.record(tx, trace, {
      resource: "raffle_closing",
      action: "raffle_closing.created",
      id: log!.id,
    });
    return {
      state: next,
      version: e.version + Number(next !== e.state),
      result,
    };
  });
}
export function report(store: Store, id: string) {
  return store.atomic(async (tx) => {
    const { at } = await lockEvent(tx, id);
    const e = await state(tx, id);
    return {
      state: e.state,
      version: e.version,
      ...(await balances(tx, id, at)),
      snapshot:
        (await tx.one(
          "SELECT quantity,version,hash,created_at FROM raffle_snapshots WHERE event_id=$1",
          id,
        )) ?? null,
      rights: await tx.rows(
        "SELECT purchase_id,units,emitted FROM ticket_entitlements WHERE event_id=$1 AND issued_at IS NULL ORDER BY created_at,purchase_id LIMIT 100",
        id,
      ),
      results: await tx.rows(
        "SELECT r.id,r.prize_id,r.algorithm,r.created_at,t.code FROM raffle_results r LEFT JOIN raffle_tickets t ON t.id=r.ticket_id WHERE r.event_id=$1 ORDER BY r.created_at,r.id",
        id,
      ),
    };
  });
}
