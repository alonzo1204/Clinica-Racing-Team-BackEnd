import { Router, type RequestHandler } from "express";
import { z } from "zod";
import type { Config } from "../../config/env.js";
import { validate } from "../../shared/validation/request.js";
import { success } from "../../shared/http/response.js";
import { ForbiddenError } from "../../shared/errors/http.js";
import { pagination } from "../audit/audit.service.js";
import { permissions } from "../identity/accounts.js";
import type { Store } from "../identity/store.js";
import { slug, revision } from "../workshop/schema.js";
import {
  schemas,
  resources,
  id,
  patch,
  listQuery,
  publicQuery,
  adminQuery,
  type Resource,
} from "./schema.js";
import {
  products,
  publicReferences,
  publicProducts,
  references,
} from "./queries.js";
import { detail, edit } from "./editor.js";
const params = z.strictObject({ id });
const page = z.strictObject(pagination);
export function adminCatalog(
  c: Config,
  store: Store,
  permit: (key: string) => RequestHandler,
  label: RequestHandler,
) {
  const r = Router();
  const read: RequestHandler = async (_req, res, next) => {
    const perms = await permissions(store, res.locals.actor.admin);
    if (!perms.includes("catalog.read") && !perms.includes("catalog.manage"))
      throw new ForbiddenError();
    next();
  };
  const manage = permit("catalog.manage");
  for (const kind of Object.keys(resources) as Resource[]) {
    const path = "/products" + (resources[kind] ? "/" + resources[kind] : "");
    r.get(
      path,
      label,
      read,
      validate(
        z.object({
          query:
            kind === "product"
              ? adminQuery
              : kind === "product_attribute"
                ? listQuery
                : page,
        }),
      ),
      async (_req, res) => {
        const q = res.locals.input.query;
        success(res, {
          page: q.page,
          pageSize: q.pageSize,
          items:
            kind === "product"
              ? await products(store, q, {
                  admin: true,
                  currency: c.APP_CURRENCY,
                })
              : await references(store, kind, q),
        });
      },
    );
    const byId = path + "/:id";
    r.get(
      byId,
      label,
      read,
      validate(z.object({ params })),
      async (_req, res) =>
        success(res, await detail(store, kind, res.locals.input.params.id)),
    );
    const write =
      (action: Parameters<typeof edit>[4]): RequestHandler =>
      async (_req, res) => {
        const input = res.locals.input;
        const result = await edit(
          store,
          res.locals.actor,
          res.locals.requestId,
          kind,
          action,
          input.body,
          input.params?.id,
        );
        success(res.status(action === "created" ? 201 : 200), result);
      };
    r.post(
      path,
      label,
      manage,
      validate(z.object({ body: schemas[kind] })),
      write("created"),
    );
    r.patch(
      byId,
      label,
      manage,
      validate(z.object({ params, body: patch })),
      write("updated"),
    );
    const command = validate(z.object({ params, body: revision }));
    r.delete(byId, label, manage, command, write("archived"));
    if (kind === "product") {
      r.post(byId + "/publish", label, manage, command, write("published"));
      r.post(byId + "/unpublish", label, manage, command, write("unpublished"));
    }
  }
  return r;
}
export function publicCatalog(c: Config, store: Store, label: RequestHandler) {
  const r = Router();
  for (const kind of ["brand", "category"] as const)
    r.get(
      "/products/" + resources[kind],
      label,
      validate(z.object({ query: page })),
      async (_req, res) => {
        const q = res.locals.input.query;
        success(res, { ...q, items: await publicReferences(store, kind, q) });
      },
    );
  r.get(
    "/products",
    label,
    validate(z.object({ query: publicQuery })),
    async (_req, res) =>
      success(res, await publicProducts(store, c, res.locals.input.query)),
  );
  r.get(
    "/products/:slug",
    label,
    validate(z.object({ params: z.strictObject({ slug }) })),
    async (_req, res) =>
      success(
        res,
        await publicProducts(
          store,
          c,
          publicQuery.parse({}),
          res.locals.input.params.slug,
        ),
      ),
  );
  return r;
}
