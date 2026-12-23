import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { validate } from "../../shared/validation/request.js";
import { success } from "../../shared/http/response.js";
import type { Store } from "../identity/store.js";
import { id } from "../catalog/schema.js";
import { slug, revision } from "../workshop/schema.js";
import {
  page,
  adminQuery,
  publicQuery,
  event,
  patch,
  terms,
  parent,
  prizeCreate,
  prizePatch,
  prizeRevision,
} from "./schema.js";
import {
  clock,
  eventById,
  events,
  prizes,
  termsRows,
  publicRead,
  pagination,
  single,
} from "./repository.js";
import { edit } from "./editor.js";
import { transitions, type Transition } from "./lifecycle.js";
const params = z.strictObject({ id }),
  child = params.extend({ childId: id });
export function adminRaffles(
  store: Store,
  permit: (permission: string) => RequestHandler,
  label: RequestHandler,
) {
  const r = Router(),
    read = permit("event.read"),
    manage = permit("event.manage");
  const root = "/raffles",
    path = root + "/:id";
  r.get(
    root,
    label,
    read,
    validate(z.object({ query: adminQuery })),
    async (_req, res) => {
      const q = res.locals.input.query,
        at = clock.now();
      success(res, {
        ...pagination(q),
        serverTime: at,
        items: await events(store, q, at, true),
      });
    },
  );
  r.get(
    path,
    label,
    read,
    validate(z.object({ params })),
    async (_req, res) => {
      const at = clock.now();
      success(res, {
        serverTime: at,
        ...(await eventById(store, res.locals.input.params.id, at)),
      });
    },
  );
  const write =
    (op: Parameters<typeof edit>[3]): RequestHandler =>
    async (_req, res) => {
      const { body, params } = res.locals.input;
      const data = await edit(
        store,
        res.locals.actor,
        res.locals.requestId,
        op,
        body,
        params?.id,
        params?.childId,
      );
      success(
        res.status(["create", "addPrize", "addTerms"].includes(op) ? 201 : 200),
        data,
      );
    };
  r.post(
    root,
    label,
    manage,
    validate(z.object({ body: event })),
    write("create"),
  );
  r.patch(
    path,
    label,
    manage,
    validate(z.object({ params, body: patch })),
    write("update"),
  );
  const command = validate(z.object({ params, body: revision }));
  r.delete(path, label, manage, command, write("archive"));
  for (const op of [
    ...(Object.keys(transitions) as Transition[]),
    "publish",
    "unpublish",
  ] as const)
    r.post(path + "/" + op, label, manage, command, write(op));
  for (const kind of ["prizes", "terms"]) {
    const sub = path + "/" + kind;
    r.get(
      sub,
      label,
      read,
      validate(z.object({ params, query: page })),
      async (_req, res) => {
        const {
          params: { id },
          query: q,
        } = res.locals.input;
        const event = await eventById(store, id, clock.now());
        const items =
          kind === "prizes"
            ? await prizes(store, id, q, true)
            : await termsRows(store, id, q);
        success(res, { ...pagination(q), eventVersion: event.version, items });
      },
    );
    r.get(
      sub + "/:childId",
      label,
      read,
      validate(z.object({ params: child })),
      async (_req, res) => {
        const { id, childId } = res.locals.input.params;
        const [item] =
          kind === "prizes"
            ? await prizes(store, id, single, true, childId)
            : await termsRows(store, id, single, childId);
        success(res, item);
      },
    );
  }
  r.post(
    path + "/prizes",
    label,
    manage,
    validate(z.object({ params, body: prizeCreate })),
    write("addPrize"),
  );
  r.patch(
    path + "/prizes/:childId",
    label,
    manage,
    validate(z.object({ params: child, body: prizePatch })),
    write("editPrize"),
  );
  r.delete(
    path + "/prizes/:childId",
    label,
    manage,
    validate(z.object({ params: child, body: prizeRevision })),
    write("archivePrize"),
  );
  r.post(
    path + "/terms",
    label,
    manage,
    validate(z.object({ params, body: terms })),
    write("addTerms"),
  );
  r.post(
    path + "/terms/:childId/publish",
    label,
    manage,
    validate(z.object({ params: child, body: parent })),
    write("publishTerms"),
  );
  return r;
}
export function publicRaffles(store: Store, label: RequestHandler) {
  const r = Router();
  r.get(
    "/raffles",
    label,
    validate(z.object({ query: publicQuery })),
    async (_req, res) =>
      success(res, await publicRead(store, res.locals.input.query)),
  );
  for (const part of ["", "status", "terms", "prizes"]) {
    r.get(
      "/raffles/:slug" + (part ? "/" + part : ""),
      label,
      validate(
        z.object({
          params: z.strictObject({ slug }),
          query: part === "prizes" ? page : z.strictObject({}),
        }),
      ),
      async (_req, res) => {
        const input = res.locals.input;
        success(
          res,
          await publicRead(
            store,
            part === "prizes" ? input.query : single,
            input.params.slug,
            part,
          ),
        );
      },
    );
  }
  return r;
}
