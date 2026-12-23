import { customerRoutes, publicCheckout } from "./modules/purchases/routes.js";
import { Store } from "./modules/identity/store.js";
import { publicRoutes } from "./modules/business.routes.js";
import { LocalStorage } from "./modules/media/storage.js";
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
} from "./shared/errors/http.js";
import { observe, handleError } from "./shared/middleware/http.js";
import type { Probe } from "./modules/health/health.service.js";
import { routes } from "./routes/index.js";
export function createApp(
  c: Config,
  probe: Probe,
  log = createLogger(c),
  identity?: IdentityOptions,
) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", false);
  app.use(observe(log), helmet());
  app.use(
    rateLimit({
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
  app.use(express.json({ limit: c.HTTP_BODY_LIMIT }));
  app.use(c.API_PREFIX, routes(probe));
  if (identity) {
    const store = new Store(identity.db);
    const media = new MediaService(
      store,
      c,
      identity.storage ?? LocalStorage.forEnvironment(c.NODE_ENV),
    );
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
