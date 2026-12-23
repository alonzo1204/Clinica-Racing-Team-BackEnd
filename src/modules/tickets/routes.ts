import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { success } from "../../shared/http/response.js";
import { validate } from "../../shared/validation/request.js";
import { NotFoundError } from "../../shared/errors/http.js";
import type { Store } from "../identity/store.js";
import { lockEvent, capacity } from "../purchases/orders.js";
const params = z.strictObject({ id: z.uuid() });
const page = z.strictObject({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
const lists = {
  tickets: {
    query: page.extend({
      status: z.enum(["AVAILABLE", "ASSIGNED"]).optional(),
    }),
    sql: "SELECT id,status,created_at,assigned_at,block_id,batch_id FROM raffle_tickets WHERE event_id=$1 AND ($4::text IS NULL OR status=$4) ORDER BY position",
  },
  "ticket-blocks": {
    query: page,
    sql: "SELECT id,start_index,quantity,created_at FROM raffle_ticket_blocks WHERE event_id=$1 ORDER BY start_index",
  },
  "ticket-batches": {
    query: page.extend({ status: z.enum(["PENDING", "COMPLETED"]).optional() }),
    sql: "SELECT id,status,quantity,created_at,completed_at FROM ticket_generation_batches WHERE event_id=$1 AND ($4::text IS NULL OR status=$4) ORDER BY created_at,id",
  },
};
async function summary(tx: Store, id: string) {
  const { at } = await lockEvent(tx, id);
  const { reserved, committed } = await capacity(tx, id, at);
  const totals = await tx.one<{ capacity: number; assigned: number }>(
    `SELECT e.capacity,e.ticket_mode AS mode,
(SELECT count(*)::int FROM raffle_ticket_blocks WHERE event_id=e.id) blocks,
(SELECT count(*)::int FROM ticket_generation_batches WHERE event_id=e.id AND completed_at IS NULL) AS "pendingBatches",
(SELECT count(*)::int FROM ticket_entitlements WHERE event_id=e.id AND issued_at IS NULL) AS "pendingRights",
(SELECT coalesce(sum(units-emitted),0)::int FROM ticket_entitlements WHERE event_id=e.id AND issued_at IS NULL) AS "pendingUnits",
count(t.id)::int materialized,count(t.id) FILTER(WHERE t.assigned_at IS NULL)::int available,count(t.assigned_at)::int assigned
FROM raffle_events e LEFT JOIN raffle_tickets t ON t.event_id=e.id WHERE e.id=$1 GROUP BY e.id`,
    id,
  );
  return {
    ...totals,
    reserved,
    committed,
    remaining: totals!.capacity - reserved - committed,
    issued: totals!.assigned,
  };
}
export function adminTickets(
  store: Store,
  permit: (key: string) => RequestHandler,
  label: RequestHandler,
) {
  const r = Router(),
    read = permit("ticket.manage");
  r.get(
    "/raffles/:id/tickets/summary",
    label,
    read,
    validate(z.object({ params, query: z.strictObject({}) })),
    async (_, res) => {
      success(
        res,
        await store.atomic((tx) => summary(tx, res.locals.input.params.id)),
      );
    },
  );
  for (const [path, list] of Object.entries(lists)) {
    r.get(
      "/raffles/:id/" + path,
      label,
      read,
      validate(z.object({ params, query: list.query })),
      async (_, res) => {
        const {
          params: { id },
          query: q,
        } = res.locals.input;
        if (!(await store.one("SELECT id FROM raffle_events WHERE id=$1", id)))
          throw new NotFoundError();
        const items = await store.rows(
          list.sql + " LIMIT $2 OFFSET $3",
          id,
          q.pageSize,
          (q.page - 1) * q.pageSize,
          ...(list.query === page ? [] : [q.status ?? null]),
        );
        success(res, { page: q.page, pageSize: q.pageSize, items });
      },
    );
  }
  return r;
}
