import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { validate } from "../../shared/validation/request.js";
import { success } from "../../shared/http/response.js";
import type { Store } from "../identity/store.js";
import { id } from "../catalog/schema.js";
import { slug, revision } from "../workshop/schema.js";
import {
  page,
  period,
  event,
  candidate,
  search,
  suggestions,
  relatedQuery,
  patch,
  schemas,
  type Kind,
} from "./schema.js";
import { edit, records, permissions, type Action } from "./editor.js";
import { searchFor, duplicates } from "./search.js";
import { related, campaigns } from "./discovery.js";
import { track, report } from "./analytics.js";
export function publicCommerce(store: Store, label: RequestHandler) {
  const r = Router();
  r.get(
    "/search",
    label,
    validate(z.object({ query: search })),
    async (_req, res) =>
      success(res, await searchFor(store, res.locals.input.query)),
  );
  r.get(
    "/search/suggestions",
    label,
    validate(z.object({ query: suggestions })),
    async (_req, res) =>
      success(
        res,
        await searchFor(store, { ...res.locals.input.query, page: 1 }, true),
      ),
  );
  r.get(
    "/promotions",
    label,
    validate(z.object({ query: page })),
    async (_req, res) => {
      const q = res.locals.input.query;
      success(res, { ...q, items: await campaigns(store, q.page, q.pageSize) });
    },
  );
  for (const kind of ["product", "motorcycle"])
    r.get(
      "/" + kind + "s/:slug/related",
      label,
      validate(
        z.object({ params: z.strictObject({ slug }), query: relatedQuery }),
      ),
      async (_req, res) =>
        success(
          res,
          await related(
            store,
            kind,
            res.locals.input.params.slug,
            res.locals.input.query.limit,
          ),
        ),
    );
  r.post(
    "/analytics/events",
    label,
    validate(z.object({ body: event })),
    async (_req, res) =>
      success(res, await track(store, res.locals.input.body)),
  );
  return r;
}
const paths = {
  promotion: "/promotions",
  synonym: "/search/synonyms",
  featured_policy: "/featured",
};
export function adminCommerce(
  store: Store,
  permit: (key: string) => RequestHandler,
  label: RequestHandler,
) {
  const r = Router();
  r.post(
    "/products/duplicate-candidates",
    label,
    permit("catalog.manage"),
    validate(z.object({ body: candidate })),
    async (_req, res) =>
      success(res, { items: await duplicates(store, res.locals.input.body) }),
  );
  for (const demand of [false, true])
    r.get(
      demand ? "/analytics/search-demand" : "/analytics",
      label,
      permit("analytics.read"),
      validate(z.object({ query: period })),
      async (_req, res) =>
        success(res, await report(store, res.locals.input.query, demand)),
    );
  const params = z.strictObject({ id });
  for (const kind of Object.keys(paths) as Kind[]) {
    const path = paths[kind],
      handle = path + "/:id";
    const manage = permit(permissions[kind]),
      read = kind === "synonym" ? manage : permit("promotion.read");
    r.get(
      path,
      label,
      read,
      validate(z.object({ query: page })),
      async (_req, res) => {
        const q = res.locals.input.query;
        success(res, { ...q, items: await records(store, kind, q) });
      },
    );
    r.get(
      handle,
      label,
      read,
      validate(z.object({ params })),
      async (_req, res) =>
        success(
          res,
          (
            await records(
              store,
              kind,
              { page: 1, pageSize: 1 },
              res.locals.input.params.id,
            )
          )[0],
        ),
    );
    const command =
      (action: Action): RequestHandler =>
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
      command("created"),
    );
    r.patch(
      handle,
      label,
      manage,
      validate(z.object({ params, body: patch })),
      command("updated"),
    );
    const versioned = validate(z.object({ params, body: revision }));
    r.delete(handle, label, manage, versioned, command("archived"));
    r.post(handle + "/publish", label, manage, versioned, command("published"));
    r.post(
      handle + "/unpublish",
      label,
      manage,
      versioned,
      command("unpublished"),
    );
  }
  return r;
}
