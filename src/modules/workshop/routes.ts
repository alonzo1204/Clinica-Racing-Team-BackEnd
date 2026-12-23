import { Router, type RequestHandler } from "express";
import { z } from "zod";
import type { Config } from "../../config/env.js";
import { validate } from "../../shared/validation/request.js";
import { success } from "../../shared/http/response.js";
import type { Store } from "../identity/store.js";
import {
  adminQuery,
  changes,
  kinds,
  paths,
  query,
  revision,
  schema,
  section,
  type Kind,
  type Action,
} from "./schema.js";
import { adminDTO, find } from "./repository.js";
import { edit, getEntry } from "./editor.js";
import { home, publicDetail, publicList } from "./public.js";
const route: RequestHandler = (req, res, next) => {
  res.locals.route = req.route.path;
  next();
};
const id = z.strictObject({ id: z.uuid() });
export function adminCMS(
  c: Config,
  store: Store,
  permit: (p: string) => RequestHandler,
) {
  const router = Router();
  for (const kind of kinds) {
    const path = "/" + paths[kind];
    const read = permit(kind + ".read"),
      manage = permit(kind + ".manage");
    const write =
      (action: Action): RequestHandler =>
      async (_req, res) => {
        const { body, params } = res.locals.input;
        const result = await edit(
          store,
          c,
          res.locals.actor,
          res.locals.requestId,
          { kind, action, body, id: params?.id },
        );
        success(res.status(action === "created" ? 201 : 200), result);
      };
    router.get(
      path,
      route,
      read,
      validate(z.object({ query: adminQuery })),
      async (_req, res) => {
        const q = res.locals.input.query;
        const entries = await find(store, kind, q, { admin: true });
        success(res, {
          page: q.page,
          pageSize: q.pageSize,
          items: entries.map(adminDTO),
        });
      },
    );
    router.get(
      path + "/:id",
      route,
      read,
      validate(z.object({ params: id })),
      async (_req, res) =>
        success(
          res,
          adminDTO(await getEntry(store, kind, res.locals.input.params.id)),
        ),
    );
    router.post(
      path,
      route,
      manage,
      validate(z.object({ body: schema(kind, c.CMS_HTTPS_ORIGINS) })),
      write("created"),
    );
    router.patch(
      path + "/:id",
      route,
      manage,
      validate(z.object({ params: id, body: changes })),
      write("updated"),
    );
    const transition = validate(z.object({ params: id, body: revision }));
    router.post(
      path + "/:id/publish",
      route,
      manage,
      transition,
      write("published"),
    );
    router.post(
      path + "/:id/unpublish",
      route,
      manage,
      transition,
      write("unpublished"),
    );
    router.delete(path + "/:id", route, manage, transition, write("archived"));
  }
  return router;
}
export function publicCMS(c: Config, store: Store) {
  const router = Router();
  const list =
    (kind: Kind): RequestHandler =>
    async (_req, res) =>
      success(res, await publicList(store, c, kind, res.locals.input.query));
  const detail =
    (kind: Kind): RequestHandler =>
    async (_req, res) =>
      success(
        res,
        await publicDetail(store, c, kind, res.locals.input.params.handle),
      );
  const empty = z.strictObject({});
  for (const kind of ["service", "gallery", "banner"] as const) {
    const path = "/" + paths[kind];
    router.get(path, route, validate(z.object({ query })), list(kind));
    if (kind !== "banner")
      router.get(
        path + "/:handle",
        route,
        validate(
          z.object({
            params: z.object({
              handle: z
                .string()
                .max(120)
                .regex(/^[a-z0-9-]+$/),
            }),
            query: empty,
          }),
        ),
        detail(kind),
      );
  }
  router.get(
    "/cms/:handle",
    route,
    validate(z.object({ params: z.object({ handle: section }), query: empty })),
    detail("cms"),
  );
  router.get(
    "/home",
    route,
    validate(z.object({ query: empty })),
    async (_req, res) => success(res, await home(store, c)),
  );
  return router;
}
