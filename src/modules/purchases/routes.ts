import { privateRoutes } from "../delivery/routes.js";
import express, { Router, type RequestHandler, type Response } from "express";
import { parse } from "cookie";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { Config } from "../../config/env.js";
import {
  ForbiddenError,
  TooManyRequestsError,
  UnauthorizedError,
  ValidationError,
} from "../../shared/errors/http.js";
import { success } from "../../shared/http/response.js";
import { validate } from "../../shared/validation/request.js";
import { id } from "../catalog/schema.js";
import { revision, slug } from "../workshop/schema.js";
import type { Providers } from "../verification/provider.js";
import type { Store } from "../identity/store.js";
import type { MediaService } from "../media/media.service.js";
import { CustomerIdentity, current, type Principal } from "./identity.js";
import { buy, cancel, detail, orders, startGuest } from "./orders.js";
import { publicMethods } from "./methods.js";
import { trust } from "../identity/throttle.js";
import { background } from "../../shared/background.js";
import { evidence, ownership, submit } from "./payments.js";
import * as s from "./schema.js";
import { sessionCookie } from "../../shared/cookie.js";
const cookie = "__Host-crt-customer-refresh";
const accepted = { accepted: true };
const params = z.strictObject({ id });
const limit = (max: number) =>
  rateLimit({
    windowMs: 900000,
    limit: max,
    legacyHeaders: false,
    handler: () => {
      throw new TooManyRequestsError();
    },
  });
const guard =
  (c: Config): RequestHandler =>
  (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    if (
      !["GET", "HEAD"].includes(req.method) &&
      (!c.CORS_ORIGINS.includes(req.get("Origin") ?? "") ||
        req.get("X-CRT-CSRF") !== "1")
    )
      throw new ForbiddenError();
    next();
  };
const identify =
  (auth: CustomerIdentity, account = false): RequestHandler =>
  async (req, res, next) => {
    const actor = await auth.principal(req.get("Authorization"));
    if (account && actor.kind !== "customer") throw new UnauthorizedError();
    res.locals.buyer = actor;
    next();
  };
const who = (res: Response): Principal => res.locals.buyer;
function confirmed(res: Response, ok: boolean) {
  if (!ok) throw new UnauthorizedError();
  success(res, accepted);
}
function grant(
  res: Response,
  v: Awaited<ReturnType<CustomerIdentity["login"]>>,
  flags: ReturnType<typeof sessionCookie>,
) {
  res.cookie(cookie, v.raw, { ...flags, expires: v.expires });
  success(res, { accessToken: v.accessToken, expiresIn: 300 });
}
export async function sendReceipt(
  res: Response,
  file: Awaited<ReturnType<typeof evidence>>,
) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Disposition", 'attachment; filename="receipt"');
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
  res.type(file.mime).send(file.data);
}
export function publicCheckout(c: Config, store: Store, providers?: Providers) {
  const r = Router(),
    auth = new CustomerIdentity(store, c, providers),
    path = "/raffles/:slug";
  const event = z.strictObject({ slug });
  r.get(
    path + "/payment-methods",
    guard(c),
    validate(z.object({ params: event })),
    async (_req, res) =>
      success(res, await publicMethods(store, res.locals.input.params.slug)),
  );
  r.post(
    path + "/guest-session",
    guard(c),
    limit(12),
    validate(z.object({ params: event })),
    async (_req, res) =>
      success(
        res.status(201),
        await startGuest(store, res.locals.input.params.slug),
      ),
  );
  r.post(
    path + "/purchases",
    guard(c),
    limit(24),
    identify(auth),
    validate(z.object({ params: event, body: s.checkout })),
    async (_req, res) => {
      const input = res.locals.input;
      success(
        res.status(201),
        await buy(
          store,
          who(res),
          input.params.slug,
          input.body,
          res.locals.requestId,
        ),
      );
    },
  );
  return r;
}
export function customerRoutes(
  c: Config,
  store: Store,
  media: MediaService,
  providers?: Providers,
) {
  const flags = sessionCookie(c);
  const r = Router(),
    auth = new CustomerIdentity(store, c, providers);
  const member = identify(auth, true),
    buyer = identify(auth),
    challenges = limit(12),
    credentials = limit(10);
  const body = (schema: z.ZodType) => validate(z.object({ body: schema }));
  r.use(guard(c));
  r.use(privateRoutes(auth, limit(20), limit(90)));
  for (const forgot of [false, true])
    r.post(
      forgot ? "/auth/forgot" : "/auth/register",
      challenges,
      body(s.register),
      async (req, res) => {
        const input = res.locals.input.body;
        const ip = req.ip ?? "unknown";
        success(res.status(202), accepted);
        background(() => auth.request(input, ip, forgot));
      },
    );
  r.post("/auth/activate", challenges, body(s.activation), async (req, res) =>
    confirmed(
      res,
      await auth.activate(
        res.locals.input.body,
        req.ip ?? "unknown",
        res.locals.requestId,
      ),
    ),
  );
  r.post("/auth/recover", challenges, body(s.recovery), async (req, res) => {
    const input = res.locals.input.body;
    const ip = req.ip ?? "unknown";
    const ok = await auth.recover(input, ip);
    if (ok) await trust(store, "customer", input.email, ip);
    confirmed(res, ok);
  });
  r.post("/auth/login", credentials, body(s.login), async (req, res) => {
    const v = res.locals.input.body;
    grant(
      res,
      await auth.login(v.email, v.password, req.ip ?? "unknown"),
      flags,
    );
  });
  r.post("/auth/refresh", limit(30), async (req, res) => {
    const raw = parse(req.get("Cookie") ?? "")[cookie];
    if (!raw) throw new UnauthorizedError();
    grant(res, await auth.refresh(raw), flags);
  });
  for (const all of [false, true])
    r.post(
      all ? "/auth/revoke-all" : "/auth/logout",
      member,
      async (_req, res) => {
        await auth.logout(who(res), all);
        res.clearCookie(cookie, flags);
        success(res, accepted);
      },
    );
  r.post(
    "/auth/change-password",
    member,
    credentials,
    body(s.changePassword),
    async (_req, res) => {
      const v = res.locals.input.body;
      await auth.changePassword(who(res), v.currentPassword, v.password);
      res.clearCookie(cookie, flags);
      success(res, accepted);
    },
  );
  for (const confirm of [false, true])
    r.post(
      "/auth/verification/" + (confirm ? "confirm" : "request"),
      member,
      challenges,
      body(confirm ? s.contactProof : s.contact),
      async (req, res) => {
        const ok = await auth.contact(
          who(res),
          res.locals.input.body,
          req.ip ?? "unknown",
          res.locals.requestId,
        );
        if (confirm) confirmed(res, ok);
        else success(res.status(202), accepted);
      },
    );
  r.get("/profile", member, async (_req, res) =>
    success(res, await current(store, who(res))),
  );
  r.get(
    "/purchases",
    member,
    validate(z.object({ query: s.purchaseQuery })),
    async (_req, res) => {
      const q = res.locals.input.query;
      success(res, {
        page: q.page,
        pageSize: q.pageSize,
        items: await orders(store, q, who(res)),
      });
    },
  );
  const path = "/purchases/:id";
  r.get(path, buyer, validate(z.object({ params })), async (_req, res) =>
    success(res, await detail(store, res.locals.input.params.id, who(res))),
  );
  r.post(
    path + "/cancel",
    buyer,
    validate(z.object({ params, body: revision })),
    async (_req, res) =>
      success(
        res,
        await cancel(
          store,
          res.locals.input.params.id,
          res.locals.input.body.version,
          res.locals.requestId,
          who(res),
        ),
      ),
  );
  for (const confirm of [false, true])
    r.post(
      path + "/claim/" + (confirm ? "confirm" : "request"),
      member,
      challenges,
      validate(z.object({ params, body: confirm ? s.claimProof : s.claim })),
      async (req, res) => {
        const ok = await ownership(
          auth,
          who(res),
          res.locals.input.params.id,
          res.locals.input.body,
          req.ip ?? "unknown",
          res.locals.requestId,
        );
        if (confirm) confirmed(res, ok);
        else success(res.status(202), accepted);
      },
    );
  r.post(
    path + "/attempts",
    buyer,
    limit(10),
    validate(z.object({ params })),
    express.raw({
      type: ["image/jpeg", "image/png", "image/webp"],
      limit: c.MEDIA_MAX_BYTES,
      inflate: false,
    }),
    async (req, res) => {
      const version = req.get("X-Purchase-Version");
      const input = s.attempt.safeParse({
        version:
          version && /^[1-9][0-9]*$/.test(version) ? Number(version) : null,
        methodId: req.get("X-Method-Id"),
        declared: req.get("X-Amount"),
        reference: req.get("X-Reference"),
        operationAt: req.get("X-Operation-At"),
      });
      if (!input.success || !Buffer.isBuffer(req.body))
        throw new ValidationError();
      const mime = req.get("Content-Type")!.split(";")[0]!.trim().toLowerCase();
      success(
        res.status(201),
        await submit(
          store,
          media,
          who(res),
          res.locals.input.params.id,
          input.data,
          mime,
          req.body,
          res.locals.requestId,
        ),
      );
    },
  );
  r.get(
    path + "/attempts/:attemptId/receipt",
    buyer,
    limit(30),
    validate(z.object({ params: params.extend({ attemptId: id }) })),
    async (_req, res) => {
      const { id, attemptId } = res.locals.input.params;
      await sendReceipt(
        res,
        await evidence(
          store,
          media,
          who(res),
          id,
          attemptId,
          res.locals.requestId,
        ),
      );
    },
  );
  return r;
}
