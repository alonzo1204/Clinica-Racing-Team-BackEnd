import { adminAutomation } from "./automation/routes.js";
import { adminOperations } from "./operations/routes.js";
import type { HealthOptions } from "./operations/health.js";
import { adminClosing, publicResults } from "./closing/routes.js";
import { adminDelivery } from "./delivery/routes.js";
import { adminFinance } from "./finance/routes.js";
import { adminReconciliation } from "./finance/reconciliation-routes.js";
import { adminTickets } from "./tickets/routes.js";
import { adminPurchases } from "./purchases/admin.js";
import { adminRaffles, publicRaffles } from "./raffles/routes.js";
import { adminCommerce, publicCommerce } from "./commerce/routes.js";
import { adminMotorcycles, publicMotorcycles } from "./motorcycles/routes.js";
import { adminCatalog, publicCatalog } from "./catalog/routes.js";
import { adminCMS, publicCMS } from "./workshop/routes.js";
import express, { Router, type RequestHandler, type Response } from "express";
import { z } from "zod";
import type { Config } from "../config/env.js";
import { validate } from "../shared/validation/request.js";
import { success } from "../shared/http/response.js";
import { HttpError, ValidationError } from "../shared/errors/http.js";
import { AuditService, filters, pagination } from "./audit/audit.service.js";
import { Store } from "./identity/store.js";
import type { Actor } from "./identity/sessions.js";
import { patch } from "./settings/settings.schema.js";
import {
  readPublic,
  readSettings,
  updateSettings,
} from "./settings/settings.service.js";
import { MediaService } from "./media/media.service.js";
import { purposes, variants } from "./media/image.js";
const id = z.strictObject({ id: z.uuid() });
const label: RequestHandler = (req, res, next) => {
  res.locals.route = req.route.path;
  next();
};
const actor = (res: Response): Actor => res.locals.actor;
function send(
  res: Response,
  file: Awaited<ReturnType<MediaService["content"]>>,
) {
  const ext = file.mime.split("/")[1];
  res.setHeader(
    "Content-Disposition",
    (file.privateFile ? "attachment" : "inline") +
      '; filename="image.' +
      ext +
      '"',
  );
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
  if (!file.privateFile)
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  res.type(file.mime).send(file.data);
}
export function publicRoutes(store: Store, media: MediaService, c: Config) {
  const r = Router();
  r.get("/settings", label, async (_req, res) =>
    success(res, await readPublic(store)),
  );
  r.get(
    "/media/:id/:variant",
    label,
    validate(z.object({ params: id.extend({ variant: z.enum(variants) }) })),
    async (_req, res) => {
      const { id, variant } = res.locals.input.params;
      send(res, await media.content(id, variant, res.locals.requestId));
    },
  );
  r.use(publicResults(store, label));
  r.use(publicRaffles(store, label));
  r.use(publicCommerce(store, label));
  r.use(publicMotorcycles(c, store, label));
  r.use(publicCatalog(c, store, label));
  r.use(publicCMS(c, store));
  return r;
}
export function businessRoutes(
  c: Config,
  store: Store,
  media: MediaService,
  permit: (permission: string) => RequestHandler,
  providers: Pick<HealthOptions, "providers" | "paymentProviders"> = {},
) {
  const r = Router();
  r.get(
    "/settings",
    label,
    permit("business.settings.read"),
    async (_req, res) => success(res, await readSettings(store)),
  );
  r.patch(
    "/settings",
    label,
    permit("business.settings.manage"),
    validate(z.object({ body: patch })),
    async (_req, res) => {
      success(
        res,
        await updateSettings(
          store,
          actor(res),
          res.locals.requestId,
          res.locals.input.body,
        ),
      );
    },
  );
  r.get(
    "/audit",
    label,
    permit("audit.read"),
    validate(z.object({ query: filters })),
    async (_req, res) => {
      const q = res.locals.input.query;
      success(res, {
        page: q.page,
        pageSize: q.pageSize,
        items: await AuditService.list(store, q),
      });
    },
  );
  r.get(
    "/media",
    label,
    permit("media.read"),
    validate(z.object({ query: z.strictObject(pagination) })),
    async (_req, res) => {
      const { page, pageSize } = res.locals.input.query;
      success(res, {
        page,
        pageSize,
        items: await media.list(actor(res), page, pageSize),
      });
    },
  );
  r.post(
    "/media",
    label,
    permit("media.manage"),
    validate(
      z.object({ query: z.strictObject({ purpose: z.enum(purposes) }) }),
    ),
    express.raw({
      type: ["image/jpeg", "image/png", "image/webp"],
      limit: c.MEDIA_MAX_BYTES,
      inflate: false,
    }),
    async (req, res) => {
      if (!req.is(["image/jpeg", "image/png", "image/webp"]))
        throw new HttpError(
          415,
          "UNSUPPORTED_MEDIA_TYPE",
          "Unsupported media type",
        );
      const name = req.get("X-File-Name") ?? "image";
      if (name.length > 255) throw new ValidationError();
      const mime = req.get("Content-Type")!.split(";")[0]!.trim().toLowerCase();
      success(
        res.status(201),
        await media.upload(
          actor(res),
          res.locals.requestId,
          res.locals.input.query.purpose,
          name,
          mime,
          req.body,
        ),
      );
    },
  );
  const byId = validate(z.object({ params: id }));
  r.get("/media/:id", label, permit("media.read"), byId, async (_req, res) =>
    success(res, await media.detail(res.locals.input.params.id, actor(res))),
  );
  r.get(
    "/media/:id/content",
    label,
    permit("media.read"),
    byId,
    async (_req, res) =>
      send(
        res,
        await media.content(
          res.locals.input.params.id,
          "large",
          res.locals.requestId,
          actor(res),
        ),
      ),
  );
  r.delete(
    "/media/:id",
    label,
    permit("media.manage"),
    byId,
    async (_req, res) =>
      success(
        res,
        await media.archive(
          res.locals.input.params.id,
          actor(res),
          res.locals.requestId,
        ),
      ),
  );
  r.use(adminAutomation(store, permit, label));
  r.use(adminOperations(store, permit, label, { config: c, ...providers }));
  r.use(adminClosing(store, permit, label));
  r.use(adminDelivery(store, permit, label));
  r.use(
    adminFinance(store, permit, label, c.RECONCILIATION_TIME_TOLERANCE_SECONDS),
  );
  r.use(adminReconciliation(store, permit, label));
  r.use(adminTickets(store, permit, label));
  r.use(adminPurchases(store, media, permit, label));
  r.use(adminRaffles(store, permit, label));
  r.use(adminCommerce(store, permit, label));
  r.use(adminMotorcycles(c, store, permit, label));
  r.use(adminCatalog(c, store, permit, label));
  r.use(adminCMS(c, store, permit));
  return r;
}
