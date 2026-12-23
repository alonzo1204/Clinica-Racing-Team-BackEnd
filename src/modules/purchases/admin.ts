import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { NotFoundError } from "../../shared/errors/http.js";
import { success } from "../../shared/http/response.js";
import { validate } from "../../shared/validation/request.js";
import { id } from "../catalog/schema.js";
import { revision } from "../workshop/schema.js";
import { single } from "../raffles/repository.js";
import type { Store } from "../identity/store.js";
import type { MediaService } from "../media/media.service.js";
import {
  cancel,
  detail,
  orders,
  capacity,
  expireLocked,
  lockEvent,
} from "./orders.js";
import {
  configure,
  configuration,
  listMethods,
  saveMethod,
} from "./methods.js";
import { evidence, review } from "./payments.js";
import { sendReceipt } from "./routes.js";
import * as s from "./schema.js";
const params = z.strictObject({ id }),
  attempt = params.extend({ attemptId: id });
async function directory(
  store: Store,
  customers: boolean,
  q: z.infer<typeof s.customerQuery> & z.infer<typeof s.participantQuery>,
  id?: string,
) {
  const paging = [id ?? null, q.pageSize, (q.page - 1) * q.pageSize];
  const rows = customers
    ? await store.rows(
        `SELECT c.id,c.first_name AS "firstName",c.last_name AS "lastName",c.country,c.created_at AS "createdAt",c.version,a.id IS NOT NULL AS registered,
 c.email_verified_at AS "emailVerifiedAt",c.phone_verified_at AS "phoneVerifiedAt" FROM customers c LEFT JOIN customer_accounts a ON c.id=a.customer_id
 WHERE ($1::uuid IS NULL OR c.id=$1) AND ($4::boolean IS NULL OR (a.id IS NOT NULL)=$4) ORDER BY c.created_at DESC,c.id LIMIT $2 OFFSET $3`,
        ...paging,
        q.registered ?? null,
      )
    : await store.rows(
        `SELECT id,event_id AS "eventId",customer_id AS "customerId",version,created_at AS "createdAt" FROM participants
 WHERE ($1::uuid IS NULL OR id=$1) AND ($4::uuid IS NULL OR event_id=$4) AND ($5::uuid IS NULL OR customer_id=$5) ORDER BY created_at DESC,id LIMIT $2 OFFSET $3`,
        ...paging,
        q.eventId ?? null,
        q.customerId ?? null,
      );
  if (id && !rows.length) throw new NotFoundError();
  return rows;
}
export function adminPurchases(
  store: Store,
  media: MediaService,
  permit: (key: string) => RequestHandler,
  label: RequestHandler,
) {
  const r = Router();
  const byId = validate(z.object({ params }));
  for (const customers of [true, false]) {
    const root = customers ? "/customers" : "/participants",
      read = permit(customers ? "customer.read" : "participant.read");
    r.get(
      root,
      label,
      read,
      validate(
        z.object({ query: customers ? s.customerQuery : s.participantQuery }),
      ),
      async (_req, res) => {
        const q = res.locals.input.query;
        success(res, {
          page: q.page,
          pageSize: q.pageSize,
          items: await directory(store, customers, q),
        });
      },
    );
    r.get(root + "/:id", label, read, byId, async (_req, res) =>
      success(
        res,
        (
          await directory(store, customers, single, res.locals.input.params.id)
        )[0],
      ),
    );
  }
  const read = permit("purchase.read"),
    manage = permit("purchase.manage");
  r.get(
    "/purchases",
    label,
    read,
    validate(z.object({ query: s.purchaseQuery })),
    async (_req, res) => {
      const q = res.locals.input.query;
      success(res, {
        page: q.page,
        pageSize: q.pageSize,
        items: await orders(store, q),
      });
    },
  );
  const order = "/purchases/:id";
  r.get(order, label, read, byId, async (_req, res) =>
    success(res, await detail(store, res.locals.input.params.id)),
  );
  r.post(
    order + "/cancel",
    label,
    manage,
    validate(z.object({ params, body: revision })),
    async (_req, res) =>
      success(
        res,
        await cancel(
          store,
          res.locals.input.params.id,
          res.locals.input.body.version,
          res.locals.requestId,
          undefined,
          res.locals.actor,
        ),
      ),
  );
  const item = order + "/attempts/:attemptId";
  r.get(
    item + "/receipt",
    label,
    permit("payment.evidence.read"),
    validate(z.object({ params: attempt })),
    async (_req, res) => {
      const { id, attemptId } = res.locals.input.params;
      await sendReceipt(
        res,
        await evidence(
          store,
          media,
          res.locals.actor,
          id,
          attemptId,
          res.locals.requestId,
        ),
      );
    },
  );
  r.get(
    item,
    label,
    permit("payment.review"),
    validate(z.object({ params: attempt })),
    async (_req, res) => {
      const { id, attemptId } = res.locals.input.params;
      const row = await store.one(
        `SELECT id,version,status,method_id AS "methodId",destination_snapshot AS destination,expected::text,declared::text,currency,reference,operation_at AS "operationAt",submitted_at AS "submittedAt",reason FROM payment_attempts WHERE purchase_id=$1 AND id=$2`,
        id,
        attemptId,
      );
      if (!row) throw new NotFoundError();
      success(res, row);
    },
  );
  for (const reject of [false, true])
    r.post(
      item + (reject ? "/reject" : "/review"),
      label,
      permit("payment.review"),
      validate(
        z.object({ params: attempt, body: reject ? s.reject : revision }),
      ),
      async (_req, res) => {
        const {
          params: { id, attemptId },
          body,
        } = res.locals.input;
        success(
          res,
          await review(
            store,
            res.locals.actor,
            id,
            attemptId,
            body.version,
            res.locals.requestId,
            body.reason,
          ),
        );
      },
    );
  const root = "/payment-methods",
    method = root + "/:id",
    event = "/raffles/:id/payment-methods",
    view = permit("payment.method.read"),
    edit = permit("payment.method.manage");
  r.get(
    root,
    label,
    view,
    validate(z.object({ query: s.methodQuery })),
    async (_req, res) => {
      const q = res.locals.input.query;
      success(res, {
        page: q.page,
        pageSize: q.pageSize,
        items: await listMethods(store, q),
      });
    },
  );
  r.get(method, label, view, byId, async (_req, res) =>
    success(
      res,
      (await listMethods(store, single, res.locals.input.params.id))[0],
    ),
  );
  r.post(
    root,
    label,
    edit,
    validate(z.object({ body: s.methods })),
    async (_req, res) =>
      success(
        res.status(201),
        await saveMethod(
          store,
          res.locals.actor,
          res.locals.requestId,
          res.locals.input.body,
        ),
      ),
  );
  r.patch(
    method,
    label,
    edit,
    validate(z.object({ params, body: s.methodPatch })),
    async (_req, res) =>
      success(
        res,
        await saveMethod(
          store,
          res.locals.actor,
          res.locals.requestId,
          res.locals.input.body,
          res.locals.input.params.id,
        ),
      ),
  );
  for (const active of [true, false])
    r.post(
      method + (active ? "/enable" : "/disable"),
      label,
      edit,
      validate(z.object({ params, body: revision })),
      async (_req, res) =>
        success(
          res,
          await saveMethod(
            store,
            res.locals.actor,
            res.locals.requestId,
            res.locals.input.body,
            res.locals.input.params.id,
            active,
          ),
        ),
    );
  r.get(event, label, view, byId, async (_req, res) =>
    success(res, await configuration(store, res.locals.input.params.id)),
  );
  r.put(
    event,
    label,
    edit,
    validate(z.object({ params, body: s.policy })),
    async (_req, res) =>
      success(
        res,
        await configure(
          store,
          res.locals.actor,
          res.locals.requestId,
          res.locals.input.params.id,
          res.locals.input.body,
        ),
      ),
  );
  r.get("/raffles/:id/capacity", label, read, byId, async (_req, res) =>
    success(
      res,
      await store.atomic(async (tx) => {
        const { eventId, at } = await lockEvent(tx, res.locals.input.params.id);
        const { reserved, committed } = await capacity(tx, eventId, at);
        const e = await tx.one<{ capacity: number }>(
          "SELECT capacity FROM raffle_events WHERE id=$1",
          eventId,
        );
        return {
          capacity: e!.capacity,
          reserved,
          committed,
          available: e!.capacity - reserved - committed,
        };
      }),
    ),
  );
  r.post(
    "/raffles/:id/expire-reservations",
    label,
    manage,
    byId,
    async (_req, res) =>
      success(
        res,
        await store.atomic(async (tx) => {
          const { eventId, at } = await lockEvent(
            tx,
            res.locals.input.params.id,
          );
          return {
            expired: await expireLocked(tx, eventId, at, res.locals.requestId),
          };
        }),
      ),
  );
  return r;
}
