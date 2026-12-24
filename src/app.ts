import { customerRoutes, publicCheckout } from "./modules/purchases/routes.js";
import { Store } from "./modules/identity/store.js";
import { publicRoutes } from "./modules/business.routes.js";
import { storageFor } from "./modules/media/storage.js";
import { isIP } from "node:net";
import { MediaService } from "./modules/media/media.service.js";
import {
  adminRoutes,
  type IdentityOptions,
} from "./modules/identity/admin.routes.js";
import express from "express";
import helmet from "helmet";
import cors from "cors";
import { rateLimit } from "express-rate-limit";
import { createLogger } from "./config/logger.js";
import type { Config } from "./config/env.js";
import {
  ForbiddenError,
  TooManyRequestsError,
  NotFoundError,
  ValidationError,
} from "./shared/errors/http.js";
import { success } from "./shared/http/response.js";
import { ingest } from "./modules/providers/inbox.js";
import { defaultProviders } from "./modules/providers/provider.js";
import { observe, handleError } from "./shared/middleware/http.js";
import type { Probe } from "./modules/health/health.service.js";
import { routes } from "./routes/index.js";
import { checkAutomation } from "./modules/operations/health.js";
export function createApp(
  c: Config,
  probe: Probe,
  log = createLogger(c),
  identity?: IdentityOptions,
) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", c.TRUST_PROXY_HOPS || false);
  if (c.CLIENT_IP_SOURCE === "x-real-ip")
    // Only behind a proxy that always overwrites this header.
    app.use((req, _res, next) => {
      const client = req.get("x-real-ip");
      if (client && isIP(client))
        Object.defineProperty(req, "ip", { value: client });
      next();
    });
  app.use(observe(log), helmet());
  // Monitors poll health often, so it has its own budget.
  const health = c.API_PREFIX + "/health";
  app.use(
    health,
    rateLimit({
      windowMs: 60000,
      limit: 120,
      legacyHeaders: false,
      handler: () => {
        throw new TooManyRequestsError();
      },
    }),
  );
  app.use(
    rateLimit({
      skip: (req) => req.path === health || req.path.startsWith(health + "/"),
      windowMs: c.RATE_LIMIT_WINDOW_MS,
      limit: c.RATE_LIMIT_MAX_REQUESTS,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      handler: () => {
        throw new TooManyRequestsError();
      },
    }),
  );
  app.use(
    cors({
      credentials: true,
      exposedHeaders: ["X-Request-ID"],
      origin(origin, cb) {
        if (!origin || c.CORS_ORIGINS.includes(origin)) cb(null, true);
        else cb(new ForbiddenError());
      },
    }),
  );
  app.post(
    c.API_PREFIX + "/public/analytics/events",
    rateLimit({
      windowMs: 60000,
      limit: 60,
      legacyHeaders: false,
      handler: () => {
        throw new TooManyRequestsError();
      },
    }),
    express.json({ limit: 1024, inflate: false }),
  );
  const providerEvents = c.API_PREFIX + "/public/providers/:code/events";
  // Signatures cover the exact bytes, so this body is never parsed early.
  app.post(
    providerEvents,
    rateLimit({
      windowMs: 60000,
      limit: 120,
      legacyHeaders: false,
      handler: () => {
        throw new TooManyRequestsError();
      },
    }),
    express.raw({ type: "application/json", limit: 8192, inflate: false }),
  );
  app.use(express.json({ limit: c.HTTP_BODY_LIMIT }));
  const automation = identity
    ? () => checkAutomation(new Store(identity.db))
    : undefined;
  app.use(c.API_PREFIX, routes(probe, automation));
  if (identity) {
    const store = new Store(identity.db);
    const media = new MediaService(
      store,
      c,
      identity.storage ?? storageFor(c.NODE_ENV),
    );
    app.post(providerEvents, async (req, res) => {
      if (!Buffer.isBuffer(req.body)) throw new ValidationError();
      const saved = await ingest(
        store,
        identity.paymentProviders ?? defaultProviders,
        String(req.params.code).toUpperCase(),
        req.headers,
        req.body,
        res.locals.requestId,
      );
      success(res.status(202), saved);
    });
    app.use(
      c.API_PREFIX + "/customer",
      customerRoutes(c, store, media, identity.providers),
    );
    app.use(
      c.API_PREFIX + "/public",
      publicCheckout(c, store, identity.providers),
    );
    app.use(c.API_PREFIX + "/public", publicRoutes(store, media, c));
    app.use(c.API_PREFIX + "/admin", adminRoutes(c, identity, media));
  }
  app.use(() => {
    throw new NotFoundError();
  });
  app.use(handleError(log));
  return app;
}
