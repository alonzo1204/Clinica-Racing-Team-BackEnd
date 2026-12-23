import { Router, type RequestHandler } from "express";
import { z } from "zod";
import type { Config } from "../../config/env.js";
import { validate } from "../../shared/validation/request.js";
import { success } from "../../shared/http/response.js";
import { NotFoundError } from "../../shared/errors/http.js";
import type { Store } from "../identity/store.js";
import { slug, revision } from "../workshop/schema.js";
import { id } from "../catalog/schema.js";
import {
  page,
  modelQuery,
  adminQuery,
  publicQuery,
  model,
  listing,
  modelPatch,
  listingPatch,
} from "./schema.js";
import {
  detail,
  models,
  listings,
  visible,
  single,
  options,
} from "./queries.js";
import { edit } from "./editor.js";
const params = z.strictObject({ id });
export function adminMotorcycles(
  c: Config,
  store: Store,
  permit: (key: string) => RequestHandler,
  label: RequestHandler,
) {
  const r = Router(),
    read = permit("motorcycle.read"),
    manage = permit("motorcycle.manage");
  for (const isModel of [true, false]) {
    const path = isModel ? "/motorcycles/models" : "/motorcycles",
      byId = path + "/:id";
    r.get(
      path,
      label,
      read,
      validate(z.object({ query: isModel ? modelQuery : adminQuery })),
      async (_req, res) => {
        const q = res.locals.input.query;
        success(res, {
          page: q.page,
          pageSize: q.pageSize,
          items: isModel
            ? await models(store, q)
            : await listings(store, q, true, c.APP_CURRENCY),
        });
      },
    );
    r.get(
      byId,
      label,
      read,
      validate(z.object({ params })),
      async (_req, res) => {
        const id = res.locals.input.params.id;
        const data = isModel
          ? (await models(store, single, id))[0]
          : await detail(store, id);
        if (!data) throw new NotFoundError();
        success(res, data);
      },
    );
    const write =
      (action: Parameters<typeof edit>[4]): RequestHandler =>
      async (_req, res) => {
        const input = res.locals.input;
        const data = await edit(
          store,
          res.locals.actor,
          res.locals.requestId,
          isModel,
          action,
          input.body,
          input.params?.id,
        );
        success(res.status(action === "created" ? 201 : 200), data);
      };
    r.post(
      path,
      label,
      manage,
      validate(z.object({ body: isModel ? model : listing })),
      write("created"),
    );
    r.patch(
      byId,
      label,
      manage,
      validate(z.object({ params, body: isModel ? modelPatch : listingPatch })),
      write("updated"),
    );
    const command = validate(z.object({ params, body: revision }));
    r.delete(byId, label, manage, command, write("archived"));
    if (!isModel) {
      r.post(byId + "/publish", label, manage, command, write("published"));
      r.post(byId + "/unpublish", label, manage, command, write("unpublished"));
    }
  }
  return r;
}
export function publicMotorcycles(
  c: Config,
  store: Store,
  label: RequestHandler,
) {
  const r = Router();
  for (const type of ["brands", "segments", "models"] as const)
    r.get(
      "/motorcycles/" + type,
      label,
      validate(z.object({ query: type === "models" ? modelQuery : page })),
      async (_req, res) => {
        const q = res.locals.input.query;
        success(res, {
          page: q.page,
          pageSize: q.pageSize,
          items: await options(store, type, q),
        });
      },
    );
  r.get(
    "/motorcycles",
    label,
    validate(z.object({ query: publicQuery })),
    async (_req, res) =>
      success(res, await visible(store, c, res.locals.input.query)),
  );
  r.get(
    "/motorcycles/:slug",
    label,
    validate(z.object({ params: z.strictObject({ slug }) })),
    async (_req, res) =>
      success(
        res,
        await visible(store, c, single, res.locals.input.params.slug),
      ),
  );
  return r;
}
