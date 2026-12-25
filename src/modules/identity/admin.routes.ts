import type { Providers as PaymentProviders } from "../providers/provider.js";
import { businessRoutes } from "../business.routes.js";
import type { MediaService } from "../media/media.service.js";
import type { StorageProvider } from "../media/storage.js";
import {
  Router,
  type Request,
  type RequestHandler,
  type Response,
} from "express";
import { parse } from "cookie";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { Config } from "../../config/env.js";
import type { Sequelize } from "sequelize";
import {
  ForbiddenError,
  UnauthorizedError,
  TooManyRequestsError,
  ValidationError,
} from "../../shared/errors/http.js";
import { success } from "../../shared/http/response.js";
import { validate } from "../../shared/validation/request.js";
import { Verification } from "../verification/engine.js";
import { background } from "../../shared/background.js";
import type { Providers } from "../verification/provider.js";
import { Store } from "./store.js";
import { trust } from "./throttle.js";
import {
  authorize,
  permissions,
  createAccount,
  updateAccount,
} from "./accounts.js";
import { Sessions, current, type Actor } from "./sessions.js";
import { Tokens, email, password } from "./secrets.js";
import { newAdmin, channel, proof } from "./schema.js";
import { IdentityVerification } from "./verification.js";
export interface IdentityOptions {
  db: Sequelize;
  providers?: Providers;
  storage?: StorageProvider;
  paymentProviders?: PaymentProviders;
}
import { sessionCookie } from "../../shared/cookie.js";
const cookie = "__Host-crt-refresh";
const ip = (req: Request) => req.ip ?? "unknown";
function grant(
  res: Response,
  result: Awaited<ReturnType<Sessions["login"]>>,
  flags: ReturnType<typeof sessionCookie>,
) {
  res.cookie(cookie, result.raw, { ...flags, expires: result.expires });
  success(res, { accessToken: result.accessToken, expiresIn: 300 });
}
function limit(max: number) {
  return rateLimit({
    windowMs: 900000,
    limit: max,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: () => {
      throw new TooManyRequestsError();
    },
  });
}
const accepted = { accepted: true };
export function adminRoutes(
  c: Config,
  { db, providers, paymentProviders }: IdentityOptions,
  media: MediaService,
) {
  const router = Router(),
    store = new Store(db),
    flags = sessionCookie(c);
  const sessions = new Sessions(
    store,
    new Tokens(Buffer.from(c.JWT_SECRET, "hex")),
  );
  const identity = new IdentityVerification(
    store,
    new Verification(store, c, providers),
  );
  const recoveryLimit = limit(6),
    challengeLimit = limit(12);
  router.use((req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    if (
      !["GET", "HEAD"].includes(req.method) &&
      (!c.CORS_ORIGINS.includes(req.get("Origin") ?? "") ||
        req.get("X-CRT-CSRF") !== "1")
    )
      throw new ForbiddenError();
    next();
  });
  const label: RequestHandler = (req, res, next) => {
    res.locals.route = "/admin" + req.route.path;
    next();
  };
  const body = (schema: z.ZodType) => validate(z.object({ body: schema }));
  router.post(
    "/auth/login",
    label,
    limit(8),
    body(z.strictObject({ email, password: z.string().min(1).max(128) })),
    async (req, res) => {
      grant(
        res,
        await sessions.login(
          res.locals.input.body.email,
          req.body.password,
          ip(req),
        ),
        flags,
      );
    },
  );
  router.post("/auth/refresh", label, limit(30), async (req, res) => {
    const raw = parse(req.headers.cookie ?? "")[cookie];
    if (!raw || !/^[-_a-zA-Z0-9]{43}$/.test(raw)) throw new UnauthorizedError();
    grant(res, await sessions.rotate(raw), flags);
  });
  router.post(
    "/auth/recovery/request",
    label,
    recoveryLimit,
    body(z.strictObject({ email })),
    (req, res) => {
      const address = res.locals.input.body.email;
      const source = ip(req);
      success(res, accepted);
      background(
        () => identity.forgot(address, source),
        () => store.event("recovery.failed"),
      );
    },
  );
  router.post(
    "/auth/recovery/confirm",
    label,
    recoveryLimit,
    body(z.strictObject({ email, proof, newPassword: password })),
    async (req, res) => {
      const data = res.locals.input.body;
      if (
        !(await identity.recover(
          data.email,
          ip(req),
          data.proof,
          data.newPassword,
        ))
      )
        throw new ValidationError();
      await trust(store, "admin", data.email, ip(req));
      success(res, accepted);
    },
  );
  // All remaining routes require a current administrative session.
  router.use(async (req, res, next) => {
    const bearer = req.get("authorization")?.match(/^Bearer ([\w.-]+)$/)?.[1];
    if (!bearer) throw new UnauthorizedError();
    const a = await sessions.tokens.read(bearer);
    await current(store, a);
    res.locals.actor = a;
    next();
  });
  const actor = (res: Response): Actor => res.locals.actor;
  const requirePermission =
    (permission: string): RequestHandler =>
    async (_req, res, next) => {
      await authorize(store, actor(res), permission);
      next();
    };
  const id = validate(z.object({ params: z.object({ id: z.uuid() }) }));
  router.get("/auth/me", label, async (_req, res) => {
    const a = actor(res);
    const user = await current(store, a);
    success(res, {
      id: a.admin,
      emailVerified: !!user.email_verified_at,
      phoneVerified: !!user.phone_verified_at,
      permissions: await permissions(store, a.admin),
    });
  });
  for (const action of ["logout", "logout-all"]) {
    router.post("/auth/" + action, label, async (_req, res) => {
      await sessions.logout(
        actor(res),
        action === "logout" ? "current" : "all",
      );
      res.clearCookie(cookie, flags);
      success(res, accepted);
    });
  }
  router.post(
    "/auth/password",
    label,
    limit(5),
    body(
      z.strictObject({
        currentPassword: z.string().max(128),
        newPassword: password,
      }),
    ),
    async (req, res) => {
      await sessions.change(
        actor(res),
        req.body.currentPassword,
        req.body.newPassword,
      );
      res.clearCookie(cookie, flags);
      success(res, accepted);
    },
  );
  router.get("/auth/sessions", label, async (_req, res) => {
    success(
      res,
      await store.rows(
        "SELECT family_id AS id,created_at,expires_at,idle_until FROM auth_sessions WHERE admin_id=$1 AND rotated_at IS NULL AND revoked_at IS NULL AND idle_until>now()",
        actor(res).admin,
      ),
    );
  });
  router.delete("/auth/sessions/:id", label, id, async (_req, res) => {
    await sessions.logout(actor(res), res.locals.input.params.id);
    success(res, accepted);
  });
  router.post(
    "/auth/verification/request",
    label,
    challengeLimit,
    body(z.strictObject({ channel })),
    async (req, res) => {
      await identity.request(actor(res), req.body.channel, ip(req));
      success(res, { received: true });
    },
  );
  router.post(
    "/auth/verification/confirm",
    label,
    challengeLimit,
    body(z.strictObject({ channel, proof })),
    async (req, res) => {
      if (
        !(await identity.confirm(
          actor(res),
          req.body.channel,
          ip(req),
          req.body.proof,
        ))
      )
        throw new ValidationError();
      success(res, accepted);
    },
  );
  router.get(
    "/accounts",
    label,
    requirePermission("admin.read"),
    async (_req, res) => {
      success(
        res,
        await store.rows(
          "SELECT a.id,a.status,r.role FROM admins a JOIN admin_roles r ON r.admin_id=a.id ORDER BY a.created_at DESC LIMIT 100",
        ),
      );
    },
  );
  router.post(
    "/accounts",
    label,
    requirePermission("admin.manage"),
    body(newAdmin),
    async (_req, res) => {
      success(
        res.status(201),
        await createAccount(store, actor(res), res.locals.input.body),
      );
    },
  );
  router.patch(
    "/accounts/:id/status",
    label,
    requirePermission("admin.manage"),
    id,
    body(z.strictObject({ status: z.enum(["active", "blocked", "disabled"]) })),
    async (req, res) => {
      await updateAccount(
        store,
        actor(res),
        String(req.params.id),
        res.locals.input.body,
      );
      success(res, accepted);
    },
  );
  router.put(
    "/accounts/:id/role",
    label,
    requirePermission("role.manage"),
    id,
    body(z.strictObject({ role: z.enum(["operator", "auditor"]) })),
    async (req, res) => {
      await updateAccount(
        store,
        actor(res),
        String(req.params.id),
        res.locals.input.body,
      );
      success(res, accepted);
    },
  );
  router.get(
    "/roles",
    label,
    requirePermission("role.read"),
    async (_req, res) =>
      success(
        res,
        await store.rows(
          "SELECT role,array_agg(permission ORDER BY permission) AS permissions FROM role_permissions GROUP BY role",
        ),
      ),
  );
  router.get(
    "/roles/permissions",
    label,
    requirePermission("role.read"),
    async (_req, res) =>
      success(
        res,
        await store.rows("SELECT code FROM permissions ORDER BY code"),
      ),
  );
  router.get(
    "/security/events",
    label,
    requirePermission("security.audit.read"),
    async (_req, res) =>
      success(
        res,
        await store.rows(
          "SELECT id,actor_id,kind,ref,created_at FROM security_events ORDER BY id DESC LIMIT 100",
        ),
      ),
  );
  router.use(
    businessRoutes(c, store, media, requirePermission, {
      providers,
      paymentProviders,
    }),
  );
  return router;
}
