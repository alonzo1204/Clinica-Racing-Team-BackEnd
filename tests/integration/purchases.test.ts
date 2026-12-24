import { providersFrom } from "../../src/modules/notifications/index.js";
import { Verification } from "../../src/modules/verification/engine.js";
import { drain } from "../../src/shared/background.js";
import { up as hardening } from "../../src/database/migrations/202612240005-auth-hardening.js";
import { up as protection } from "../../src/database/migrations/202612240006-cloud-readiness.js";
import { Tokens } from "../../src/modules/identity/secrets.js";
import { demoContent } from "../../src/database/demo.js";
import {
  up as closingUp,
  down as closingDown,
} from "../../src/database/migrations/202612230012-closing.js";
import { up as automationUp } from "../../src/database/migrations/202612240001-automation.js";
import { Worker } from "../../src/modules/automation/engine.js";
import { importCatalog, integrity } from "../../src/database/catalog.js";
import { createHash } from "node:crypto";
import { csvCell } from "../../src/modules/closing/routes.js";
import {
  up as deliveryUp,
  down as deliveryDown,
} from "../../src/database/migrations/202612230011-delivery.js";
import {
  consumeEvents,
  dispatch,
  legacyReady,
  recoverInterrupted,
  retry,
} from "../../src/modules/delivery/processor.js";
import {
  up as financeUp,
  down as financeDown,
} from "../../src/database/migrations/202612230010-finance.js";
import { decide } from "../../src/modules/finance/service.js";
import { recordMovement } from "../../src/modules/finance/movements.js";
import { compatible } from "../../src/modules/tickets/limits.js";
import {
  up as ticketUp,
  down as ticketDown,
} from "../../src/database/migrations/202612230009-tickets.js";
import { TicketEngine } from "../../src/modules/tickets/engine.js";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { it, expect, describe, beforeAll, afterAll, vi } from "vitest";
import request from "supertest";
import sharp from "sharp";
import {
  readConfig,
  parseConfig,
  assertTestTarget,
  type Config,
} from "../../src/config/env.js";
import { connect } from "../../src/database/connection.js";
import { up as identity } from "../../src/database/migrations/202612230001-admin-identity.js";
import { up as business } from "../../src/database/migrations/202612230002-business-media.js";
import { up as workshop } from "../../src/database/migrations/202612230003-workshop-cms.js";
import { up as catalog } from "../../src/database/migrations/202612230004-product-catalog.js";
import { up as motorcycles } from "../../src/database/migrations/202612230005-motorcycles.js";
import { clock } from "../../src/modules/raffles/repository.js";
import { up as commerce } from "../../src/database/migrations/202612230006-commerce.js";
import { up as raffles } from "../../src/database/migrations/202612230007-raffles.js";
import type { Providers } from "../../src/modules/verification/provider.js";
import {
  up,
  down,
} from "../../src/database/migrations/202612230008-purchases.js";
import { Store } from "../../src/modules/identity/store.js";
import {
  up as reconciliationUp,
  down as reconciliationDown,
} from "../../src/database/migrations/202612240002-reconciliation.js";
import { up as operations } from "../../src/database/migrations/202612240003-operations.js";
import {
  up as scopeUp,
  down as scopeDown,
} from "../../src/database/migrations/202612240004-transaction-scope.js";
import {
  paycapStandby,
  TestProvider,
  type PaymentProvider,
} from "../../src/modules/providers/provider.js";
import { processInbox } from "../../src/modules/providers/inbox.js";
import { startChild } from "../helpers/child.js";
import { reconcilePending } from "../../src/modules/finance/auto.js";
import { perceptualHash } from "../../src/modules/ocr/engine.js";
import { extractPending } from "../../src/modules/ocr/service.js";
import { MediaService } from "../../src/modules/media/media.service.js";
import {
  claim,
  recover,
  schedule,
  settle as settleJob,
  LeaseLostError,
} from "../../src/modules/automation/repository.js";
import { handlers } from "../../src/modules/automation/handlers.js";
import { bootstrap } from "../../src/modules/identity/accounts.js";
import { createApp } from "../../src/app.js";
import { LocalStorage } from "../../src/modules/media/storage.js";
import { AuditService } from "../../src/modules/audit/audit.service.js";
describe.skipIf(!existsSync(".env.test"))("MP09 purchases", () => {
  let schemaName = "";
  let seedOwner: { email: string; password: string };
  let config: Config,
    store: Store,
    root: string,
    disk: LocalStorage,
    owner: string,
    operator: string,
    auditor: string,
    bytes: Buffer;
  const base = "/api/v1/admin",
    pub = "/api/v1/public";
  let proof = "";
  const delivery: Providers["EMAIL_OTP"] = {
    kind: "test",
    mode: "local",
    send: async (input) => {
      proof = input.secret;
      return "delivered";
    },
  };
  const providers: Providers = {
    EMAIL_OTP: delivery,
    SMS_OTP: delivery,
    EMAIL_LINK: delivery,
  };
  const api = (live = true) =>
    request(
      createApp(config, async () => undefined, undefined, {
        db: store.db,
        storage: disk,
        providers: live ? providers : undefined,
      }),
    );
  const headers = (token = owner) => ({
    Authorization: token,
    Origin: config.CORS_ORIGINS[0]!,
    "X-CRT-CSRF": "1",
  });
  const upload = async (purpose: string): Promise<string> =>
    (
      await api()
        .post(base + "/media?purpose=" + purpose)
        .set(headers())
        .type("image/png")
        .send(bytes)
        .expect(201)
    ).body.data.id;
  const post = (path: string, body: object, token = owner) =>
    api()
      .post(base + "/" + path)
      .set(headers(token))
      .send(body);
  const read = (path: string) => api().get(pub + "/" + path);
  beforeAll(async () => {
    config = { ...readConfig(), SMS_DAILY_LIMIT: 2 };
    assertTestTarget(config);
    const db = connect(config);
    const schema = "mp09_" + randomUUID().replaceAll("-", "");
    db.addHook("afterConnect", async (conn) => {
      if (
        !conn ||
        typeof conn !== "object" ||
        !("query" in conn) ||
        typeof conn.query !== "function"
      )
        throw Error("Expected PG");
      await conn.query("SET search_path TO " + schema);
    });
    store = new Store(db);
    expect(
      await store.one("SELECT current_user AS role,current_database() AS name"),
    ).toEqual({ role: config.DB_USER, name: config.DB_NAME });
    await db.query("CREATE SCHEMA " + schema);
    const context = db.getQueryInterface();
    await identity({ context });
    await business({ context });
    await workshop({ context });
    await catalog({ context });
    await motorcycles({ context });
    await commerce({ context });
    await raffles({ context });
    const form = { email: "owner@example.test", password: randomUUID() };
    seedOwner = form;
    await bootstrap(store, form);
    await up({ context });
    await down({ context });
    await up({ context });
    await ticketUp({ context });
    await ticketDown({ context });
    await ticketUp({ context });
    await financeUp({ context });
    await financeDown({ context });
    await financeUp({ context });
    await deliveryUp({ context });
    await deliveryDown({ context });
    await deliveryUp({ context });
    await closingUp({ context });
    await closingDown({ context });
    await closingUp({ context });
    await automationUp({ context });
    await reconciliationUp({ context });
    await reconciliationDown({ context });
    await reconciliationUp({ context });
    await operations({ context });
    await scopeUp({ context });
    await scopeDown({ context });
    await scopeUp({ context });
    await hardening({ context });
    await protection({ context });
    schemaName = schema;
    root = await mkdtemp(join(tmpdir(), "crt-cms-"));
    disk = new LocalStorage(root, "test");
    bytes = await sharp({
      create: { width: 24, height: 16, channels: 3, background: "green" },
    })
      .png()
      .toBuffer();
    const login = async (data: typeof form) =>
      "Bearer " +
      (await post("auth/login", data, "none").expect(200)).body.data
        .accessToken;
    owner = await login(form);
    const other = { email: "operator@example.test", password: randomUUID() };
    await post("accounts", other).expect(201);
    operator = await login(other);
    const reader = { email: "auditor@example.test", password: randomUUID() };
    const r = await post("accounts", reader).expect(201);
    await api()
      .put(base + "/accounts/" + r.body.data.id + "/role")
      .set(headers())
      .send({ role: "auditor" })
      .expect(200);
    auditor = await login(reader);
  }, 20000);
  afterAll(async () => {
    if (store) await store.db.close();
    if (root) await rm(root, { recursive: true, force: true });
  });
  async function unprotected(work: () => Promise<unknown>) {
    const toggle = async (state: string) => {
      for (const table of ["payment_movements", "payment_reconciliation_cases"])
        await store.rows(`ALTER TABLE ${table} ${state} TRIGGER USER`);
    };
    await toggle("DISABLE");
    try {
      await work();
    } finally {
      await toggle("ENABLE");
    }
  }
  const create = async (path: string, body: object): Promise<string> =>
    (await post(path, body).expect(201)).body.data.id;
  const get = (path: string, token = owner) =>
    api()
      .get(base + "/" + path)
      .set(headers(token));
  const opensAt = "2030-01-02T00:00:00.000Z",
    closesAt = "2030-01-03T00:00:00.000Z",
    publishAt = "2030-01-01T00:00:00.000Z",
    drawAt = "2030-01-04T00:00:00.000Z";
  const time = (at: string) =>
    vi.spyOn(clock, "now").mockReturnValue(new Date(at));
  const image = (mediaId: string) => ({
    mediaId,
    slot: "primary",
    alt: "Foto",
  });
  const data = (code: string) => ({
    code,
    name: code,
    summary: "Resumen",
    description: "Descripción",
    unitPrice: "10.25",
    currency: "PEN",
    capacity: 2,
    opensAt,
    closesAt,
    publishAt,
    drawAt,
    timeZone: "America/Lima",
    ticketMode: "INCREMENTAL_POOL",
    numberFrom: 1,
    numberTo: 100,
    blockSize: 2,
    refillThreshold: 1,
    winnerMode: "INTERNAL_DRAW",
  });
  const prize = {
    name: "Premio",
    description: "Descripción",
    deliveryConditions: "Ejemplo",
    position: 1,
  };
  const terms = {
    title: "Sintético",
    content: [{ heading: "Ejemplo", body: "Contenido de prueba" }],
  };
  const prepare = async (code: string, extra: object = {}) => {
    const id = await create("raffles", {
      ...data(code),
      ...extra,
      featured: true,
      images: [image(await upload("raffle"))],
    });
    const path = "raffles/" + id;
    const prizeId = await create(path + "/prizes", {
      eventVersion: 1,
      ...prize,
    });
    const termsId = await create(path + "/terms", {
      eventVersion: 2,
      ...terms,
    });
    await post(path + "/terms/" + termsId + "/publish", {
      eventVersion: 3,
    }).expect(200);
    await post(path + "/publish", { version: 4 }).expect(200);
    await post(path + "/schedule", { version: 5 }).expect(200);
    return { path, id, prizeId, termsId };
  };
  const customer = "/api/v1/customer";
  const send = (route: string, data: object, token = "none") =>
    api()
      .post(customer + "/" + route)
      .set(headers(token))
      .send(data);
  const mine = (path: string, token: string) =>
    api()
      .get(customer + "/" + path)
      .set(headers(token));
  const profile = (email: string) => ({
    email,
    firstName: "Persona",
    lastName: "Sintetica",
    country: "PE",
  });
  const signup = async (email: string) => {
    const password = randomUUID(),
      channel = "EMAIL_OTP";
    const requested = await send("auth/register", { email, channel }).expect(
      202,
    );
    await drain();
    expect(requested.body.data).toEqual({ accepted: true });
    await send("auth/activate", {
      profile: { ...profile(email), phone: "+12025550123" },
      channel,
      proof,
      password,
    }).expect(200);
    const response = await send("auth/login", { email, password }).expect(200);
    return {
      password,
      token: "Bearer " + response.body.data.accessToken,
      cookie: String(response.headers["set-cookie"]).split(";")[0]!,
    };
  };
  const advanceDeliveryWindow = () =>
    store.rows(
      "UPDATE verification_challenges SET created_at=clock_timestamp()-interval '2 minutes' WHERE subject LIKE 'customer:%' RETURNING id",
    );
  const setup = async (code: string, configure = true, extra: object = {}) => {
    time(opensAt);
    const e = await prepare(code, extra);
    const method = await create("payment-methods", {
      name: "Método de prueba",
      type: "OTHER_MANUAL",
      currency: "PEN",
      holder: "Sintetico",
      destination: "DESTINO-PRUEBA",
      instructions: "Sintético",
      qrId: await upload("payment_qr"),
    });
    const settings = {
      eventVersion: 6,
      minUnits: 1,
      maxUnits: 2,
      durationMinutes: 10,
      activeLimit: 2,
      expiryPolicy: "RELEASE_UNPAID",
      requirePhone: false,
      requireDocument: false,
      methodIds: [method],
    };
    const put = () =>
      api()
        .put(base + "/" + e.path + "/payment-methods")
        .set(headers())
        .send(settings);
    await put().expect(400);
    await post("payment-methods/" + method + "/enable", { version: 1 }).expect(
      200,
    );
    if (configure) await put().expect(200);
    await post(e.path + "/open", { version: configure ? 7 : 6 }).expect(200);
    const root = pub + "/raffles/" + code;
    const guest = async () =>
      "Guest " +
      (
        await api()
          .post(root + "/guest-session")
          .set(headers())
          .expect(201)
      ).body.data.token;
    const payload = (email: string, units = 1) => ({
      termsId: e.termsId,
      accepted: true,
      idempotencyKey: randomUUID(),
      units,
      guest: profile(email),
    });
    const buy = (token: string, body: object) =>
      api()
        .post(root + "/purchases")
        .set(headers(token))
        .send(body);
    return { ...e, guest, buy, payload, method, code, put };
  };
  it("keeps disabled delivery closed and separates admin/customer credentials, rotation and recovery", async () => {
    const email = "customer@example.test";
    await api(false)
      .post(customer + "/auth/register")
      .set(headers())
      .send({ channel: "EMAIL_OTP", email })
      .expect(202);
    await drain();
    await api(false)
      .post(customer + "/auth/activate")
      .set(headers())
      .send({
        profile: profile(email),
        proof: "000000",
        channel: "EMAIL_OTP",
        password: randomUUID(),
      })
      .expect(401);
    const { token, cookie } = await signup(email);
    await get("customers", token).expect(401);
    await mine("profile", owner).expect(401);
    expect((await mine("profile", token)).body.data.phoneVerifiedAt).toBeNull();
    const sms = { channel: "SMS_OTP", purpose: "PHONE_VERIFICATION" };
    await send("auth/verification/request", sms, token).expect(202);
    await send("auth/verification/confirm", { ...sms, proof }, token).expect(
      200,
    );
    await send("auth/verification/confirm", { ...sms, proof }, token).expect(
      401,
    );
    expect(
      (await mine("profile", token)).body.data.phoneVerifiedAt,
    ).toBeTruthy();
    const refresh = () => send("auth/refresh", {}).set("Cookie", cookie);
    const next = (await refresh().expect(200)).body.data.accessToken;
    await mine("profile", token).expect(401);
    await refresh().expect(401);
    await mine("profile", "Bearer " + next).expect(401);
    await advanceDeliveryWindow();
    const reset = { email, channel: "EMAIL_LINK" };
    await send("auth/forgot", reset).expect(202);
    await drain();
    const password = randomUUID();
    await send("auth/recover", { ...reset, proof, password }).expect(200);
    const session =
      "Bearer " +
      (await send("auth/login", { email, password }).expect(200)).body.data
        .accessToken;
    await advanceDeliveryWindow();
    const emailChange = {
      purpose: "EMAIL_CHANGE",
      channel: "EMAIL_OTP",
      newEmail: "updated@example.test",
      currentPassword: password,
    };
    await send("auth/verification/request", emailChange, session).expect(202);
    await send(
      "auth/verification/confirm",
      { ...emailChange, proof },
      session,
    ).expect(200);
    await mine("profile", session).expect(401);
    const updated =
      "Bearer " +
      (
        await send("auth/login", {
          email: emailChange.newEmail,
          password,
        }).expect(200)
      ).body.data.accessToken;
    await send(
      "auth/change-password",
      { currentPassword: password, password: randomUUID() },
      updated,
    ).expect(200);
    await mine("profile", updated).expect(401);
    await mine("profile", session).expect(401);
  }, 20000);
  it("checks policy, exact terms, immutable totals and competing reservations on PostgreSQL", async () => {
    const blocked = await setup("missing", false);
    await blocked
      .buy(await blocked.guest(), blocked.payload("a@example.test"))
      .expect(409);
    const e = await setup("pool");
    expect(
      (await read("raffles/pool/payment-methods").expect(200)).body.data
        .items[0].id,
    ).toBe(e.method);
    const token = await e.guest(),
      payload = e.payload("a@example.test");
    await e.buy(token, { ...payload, total: "0.01" }).expect(400);
    await e.buy(token, { ...payload, termsId: randomUUID() }).expect(409);
    const pair = await Promise.all([
      e.buy(token, payload).expect(201),
      e.buy(token, payload).expect(201),
    ]);
    const purchase = pair[0].body.data;
    expect(pair[1].body.data.id).toBe(purchase.id);
    expect(purchase.total).toBe("10.25");
    await e.buy(token, { ...payload, units: 2 }).expect(409);
    const [a, b] = await Promise.all([e.guest(), e.guest()]);
    const last = await Promise.all([
      e.buy(a, e.payload("b@example.test")),
      e.buy(b, e.payload("c@example.test")),
    ]);
    expect(last.map((x) => x.status).sort()).toEqual([201, 409]);
    await mine("purchases/" + purchase.id, b).expect(404);
    await post(e.path + "/cancel", { version: 8 }).expect(409);
    expect((await get(e.path + "/capacity")).body.data).toMatchObject({
      reserved: 2,
      available: 0,
    });
    time("2030-01-02T00:10:00Z");
    expect(
      (await mine("purchases/" + purchase.id, token)).body.data.status,
    ).toBe("EXPIRED");
    const fresh = await e.guest();
    expect(
      (await e.buy(fresh, e.payload("d@example.test", 2)).expect(201)).body.data
        .total,
    ).toBe("20.50");
    expect(
      (await post(e.path + "/expire-reservations", {})).body.data.expired,
    ).toBe(0);
    await post(e.path + "/close", { version: 8 }).expect(200);
    await api()
      .delete(base + "/" + e.path)
      .set(headers())
      .send({ version: 9 })
      .expect(409);
  });
  it("requires explicit ownership proof, never links by email, and isolates guest purchases", async () => {
    const email = "link@example.test",
      e = await setup("link"),
      guest = await e.guest();
    const purchase = (await e.buy(guest, e.payload(email)).expect(201)).body
      .data;
    const { token } = await signup(email),
      path = "purchases/" + purchase.id;
    await mine(path, token).expect(404);
    await advanceDeliveryWindow();
    await send(path + "/claim/request", { channel: "EMAIL_OTP" }, token).expect(
      202,
    );
    await send(
      path + "/claim/confirm",
      { channel: "EMAIL_OTP", proof },
      token,
    ).expect(200);
    await mine(path, guest).expect(401);
    expect((await mine("purchases", token)).body.data.items).toHaveLength(1);
    await send(path + "/cancel", { version: 2 }, token).expect(200);
    const body = {
      termsId: e.termsId,
      accepted: true,
      units: 2,
      idempotencyKey: randomUUID(),
    };
    await e.buy(token, body).expect(201);
    await get("purchases", auditor).expect(200);
    await get("customers", operator).expect(403);
    await get("participants", auditor).expect(403);
  });
  it("preserves private originals and serializes payment evidence, corrections and expiry", async () => {
    const e = await setup("payment"),
      token = await e.guest(),
      other = await e.guest();
    const p = (await e.buy(token, e.payload("pay@example.test", 2)).expect(201))
      .body.data;
    const path = "purchases/" + p.id;
    const submit = (
      version = 1,
      amount = "20.50",
      auth = token,
      buffer = bytes,
    ) =>
      api()
        .post(customer + "/" + path + "/attempts")
        .set(headers(auth))
        .set({
          "X-Purchase-Version": String(version),
          "X-Method-Id": e.method,
          "X-Amount": amount,
          "X-Reference": "TEST-REF",
          "X-Operation-At": opensAt,
        })
        .type("image/png")
        .send(buffer);
    await submit(1, "0.01").expect(400);
    await submit(1, "20.50", other).expect(404);
    await submit(1, "20.50", token, Buffer.from("invalid")).expect(400);
    const pair = await Promise.all([submit(), submit()]);
    expect(pair.map((r) => r.status).sort()).toEqual([201, 409]);
    const a = pair.find((r) => r.status === 201)!.body.data.attempts[0];
    const item = path + "/attempts/" + a.id;
    const receipt = item + "/receipt";
    expect((await mine(receipt, token).expect(200)).body).toEqual(bytes);
    await mine(receipt, other).expect(404);
    await get(receipt, auditor).expect(403);
    await get(receipt).expect(200);
    const asset = await store.one<{ receipt_id: string }>(
      "SELECT receipt_id FROM payment_attempts WHERE id=$1",
      a.id,
    );
    await read("media/" + asset!.receipt_id + "/large").expect(404);
    await get("media/" + asset!.receipt_id + "/content").expect(404);
    await expect(
      store.rows(
        "UPDATE payment_attempts SET expected=0.01,declared=0.01 WHERE id=$1 RETURNING id",
        a.id,
      ),
    ).rejects.toThrow();
    await post(item + "/review", { version: 1 }).expect(200);
    await post(item + "/reject", { version: 2, reason: "UNREADABLE" }).expect(
      200,
    );
    const res = await submit(3).expect(201);
    expect(res.body.data.attempts).toHaveLength(2);
    time("2030-01-02T01:00:00Z");
    await post(e.path + "/expire-reservations", {}).expect(200);
    expect((await get(e.path + "/capacity")).body.data.available).toBe(0);
    await e.buy(other, e.payload("another@example.test")).expect(409);
    await send(path + "/cancel", { version: 4 }, token).expect(409);
    expect((await mine(path, token)).body.data.status).toBe("UNDER_REVIEW");
  });
  it("rolls back audit failures and samples time only after the event lock", async () => {
    const e = await setup("race"),
      token = await e.guest(),
      payload = e.payload("lock@example.test");
    const audit = vi
      .spyOn(AuditService, "record")
      .mockRejectedValueOnce(Error("test audit"));
    try {
      await e.buy(token, payload).expect(500);
    } finally {
      audit.mockRestore();
    }
    expect((await get(e.path + "/capacity")).body.data.available).toBe(2);
    let pending: Promise<number> | undefined;
    await store.atomic(async (tx) => {
      await tx.rows(
        "SELECT id FROM raffle_events WHERE id=$1 FOR UPDATE",
        e.id,
      );
      pending = e.buy(token, payload).then((r) => r.status);
      let waiting = false;
      for (let n = 0; n < 200 && !waiting; n++) {
        waiting = !!(await tx.one(
          "SELECT 1 FROM pg_locks w JOIN pg_locks h ON w.transactionid=h.transactionid WHERE h.pid=pg_backend_pid() AND NOT w.granted",
        ));
      }
      time(closesAt);
      expect(waiting).toBe(true);
    });
    expect(await pending).toBe(409);
    expect(
      await store.rows("SELECT id FROM purchases WHERE event_id=$1", e.id),
    ).toHaveLength(0);
    await expect(
      down({ context: store.db.getQueryInterface() }),
    ).rejects.toThrow(/history/);
    vi.restoreAllMocks();
  });
  const trace = { process: "ticket.engine", requestId: randomUUID() } as const;
  const refill = (id: string) =>
    store.atomic((tx) => TicketEngine.replenish(tx, id, trace));
  const assign = (id: string, p: string) =>
    store.atomic((tx) => TicketEngine.register(tx, id, p, trace));
  async function fixture(e: Awaited<ReturnType<typeof setup>>, units: number) {
    const token = await e.guest();
    const p: string = (
      await e
        .buy(token, e.payload(randomUUID() + "@example.test", units))
        .expect(201)
    ).body.data.id;
    await api()
      .post(customer + "/purchases/" + p + "/attempts")
      .set(headers(token))
      .set({
        "X-Purchase-Version": "1",
        "X-Method-Id": e.method,
        "X-Amount": (10.25 * units).toFixed(2),
        "X-Reference": "TEST-REF",
        "X-Operation-At": opensAt,
      })
      .type("image/png")
      .send(bytes)
      .expect(201);
    await store.rows(
      "UPDATE purchases SET status='CONFIRMED' WHERE id=$1 RETURNING id",
      p,
    );
    await store.rows(
      "UPDATE purchase_reservations SET committed_at=now() WHERE purchase_id=$1 RETURNING id",
      p,
    );
    await expect(assign(e.id, p)).rejects.toThrow();
    await store.rows(
      "UPDATE payment_attempts SET status='APPROVED' WHERE purchase_id=$1 RETURNING id",
      p,
    );
    return p;
  }
  it("MP10 serializes replenishment and assignments with exact immutable ranges", async () => {
    const e = await setup("ticketpool", true, {
      capacity: 3,
      numberFrom: 0,
      numberTo: 2,
      ticketWidth: 6,
    });
    const p = await fixture(e, 2),
      q = await fixture(e, 1);
    await expect(
      store.atomic(async (tx) => {
        await TicketEngine.register(tx, e.id, p, trace);
        throw Error("abort");
      }),
    ).rejects.toThrow("abort");
    expect(
      await store.rows("SELECT id FROM raffle_tickets WHERE event_id=$1", e.id),
    ).toHaveLength(0);
    expect(
      await store.rows(
        "SELECT id FROM audit_logs WHERE resource_id=$1 AND resource_type='ticket_pool'",
        e.id,
      ),
    ).toHaveLength(0);
    const pair = await Promise.all([refill(e.id), refill(e.id)]);
    expect(pair.map((x) => x.generated)).toEqual([2, 2]);
    const [first, second, retry] = await Promise.all([
      assign(e.id, p),
      assign(e.id, q),
      assign(e.id, p),
    ]);
    expect(first).toEqual(retry);
    expect(first).toHaveLength(2);
    expect(second).toHaveLength(1);
    expect(await refill(e.id)).toEqual({ generated: 3, available: 0 });
    expect(
      await store.rows(
        "SELECT code FROM raffle_tickets WHERE event_id=$1 ORDER BY code",
        e.id,
      ),
    ).toEqual(["000000", "000001", "000002"].map((code) => ({ code })));
    await expect(
      store.rows(
        "UPDATE raffle_tickets SET number=99 WHERE event_id=$1 RETURNING id",
        e.id,
      ),
    ).rejects.toThrow();
    await expect(
      store.rows(
        "UPDATE raffle_events SET ticket_width=7 WHERE id=$1 RETURNING id",
        e.id,
      ),
    ).rejects.toThrow();
    const path = e.path + "/tickets";
    await get(path, operator).expect(403);
    await get(path + "?pageSize=101").expect(400);
    const list = (await get(path + "?pageSize=1&status=ASSIGNED").expect(200))
      .body.data.items;
    expect(list).toHaveLength(1);
    expect(list[0]).not.toHaveProperty("code");
    expect((await get(path + "/summary").expect(200)).body.data).toMatchObject({
      blocks: 2,
      assigned: 3,
      remaining: 0,
      committed: 3,
    });
    expect(
      (await get(e.path + "/ticket-blocks").expect(200)).body.data.items.map(
        (r: { quantity: number }) => r.quantity,
      ),
    ).toEqual([2, 1]);
    const other = await setup("ticketother", true, {
      numberFrom: 0,
      numberTo: 1,
    });
    await expect(assign(other.id, p)).rejects.toThrow();
    await refill(other.id);
    expect(
      await store.rows(
        "SELECT id FROM raffle_tickets WHERE event_id=$1",
        other.id,
      ),
    ).toHaveLength(2);
    await expect(
      ticketDown({ context: store.db.getQueryInterface() }),
    ).rejects.toThrow(/history/);
    vi.restoreAllMocks();
  }, 20000);
  it("MP10 retains exact legacy rights and resumes interrupted bounded segments", async () => {
    const e = await setup("ticketlegacy", true, {
      ticketMode: "LEGACY",
      blockSize: null,
      refillThreshold: null,
      numberTo: 2,
    });
    const p = await fixture(e, 2);
    await Promise.all([assign(e.id, p), assign(e.id, p)]);
    expect(
      await store.rows(
        "SELECT units,emitted FROM ticket_entitlements WHERE purchase_id=$1",
        p,
      ),
    ).toEqual([{ units: 2, emitted: 0 }]);
    const batch = randomUUID();
    const run = (op: "prepare" | "run", key = batch) =>
      store.atomic((tx) =>
        TicketEngine.legacySegment(tx, e.id, p, key, 1, trace, op),
      );
    await expect(run("prepare")).rejects.toThrow();
    await store.rows(
      "UPDATE raffle_events SET state='RECONCILING' WHERE id=$1 RETURNING id",
      e.id,
    );
    await run("prepare");
    await expect(
      store.atomic(async (tx) => {
        await TicketEngine.legacySegment(tx, e.id, p, batch, 1, trace, "run");
        throw Error("interrupted");
      }),
    ).rejects.toThrow("interrupted");
    expect(
      (await get(e.path + "/ticket-batches").expect(200)).body.data.items[0]
        .status,
    ).toBe("PENDING");
    await Promise.all([run("run"), run("run")]);
    const next = randomUUID();
    await run("prepare", next);
    await run("run", next);
    await expect(run("prepare", randomUUID())).rejects.toThrow();
    expect(await assign(e.id, p)).toMatchObject({
      units: 2,
      emitted: 2,
      status: "ISSUED",
    });
    expect(
      await store.rows("SELECT id FROM raffle_tickets WHERE purchase_id=$1", p),
    ).toHaveLength(2);
    vi.restoreAllMocks();
  }, 15000);
  it("MP10 samples a sparse global range in bounded chunks", async () => {
    const e = await setup("ticketvolume", true, {
      capacity: 2000,
      blockSize: 2000,
      numberTo: 2147483647,
    });
    const start = performance.now();
    await refill(e.id);
    const elapsed = performance.now() - start;
    expect(
      await store.one(
        "SELECT count(distinct number)::int n FROM raffle_tickets WHERE event_id=$1",
        e.id,
      ),
    ).toEqual({ n: 2000 });
    process.stdout.write("MP10 PostgreSQL 2000: " + elapsed + " ms\n");
    vi.restoreAllMocks();
  }, 15000);
  let tint = 30;
  async function financial(
    code: string,
    options: {
      external?: boolean;
      legacy?: boolean;
      shared?: boolean;
      auto?: boolean;
    } = {},
  ) {
    const e = await setup(
      code,
      true,
      options.external
        ? { winnerMode: "EXTERNAL_RESULT" }
        : options.legacy
          ? { ticketMode: "LEGACY", blockSize: null, refillThreshold: null }
          : {},
    );
    const reference = randomUUID(),
      token = await e.guest();
    const p: string = (
      await e
        .buy(token, {
          ...e.payload(randomUUID() + "@example.test", 2),
          ...(code === "grantaccess"
            ? {
                guest: {
                  ...profile("grant@example.test"),
                  phone: "+12025550126",
                },
              }
            : {}),
        })
        .expect(201)
    ).body.data.id;
    const form = {
      externalId: randomUUID(),
      methodId: e.method,
      channel: "OTHER_MANUAL" as const,
      destination: "DESTINO-PRUEBA",
      amount: "20.50",
      currency: "PEN",
      operationAt: opensAt,
      evidenceRef: randomUUID(),
      reference: reference.toUpperCase(),
    };
    const m = options.auto
      ? await recordMovement(store, null, randomUUID(), form)
      : (await post("payment-movements", form).expect(200)).body.data;
    const file = options.shared
      ? bytes
      : await sharp({
          create: {
            width: 24,
            height: 16,
            channels: 3,
            background: { r: tint++, g: 5, b: 20 },
          },
        })
          .png()
          .toBuffer();
    await api()
      .post(customer + "/purchases/" + p + "/attempts")
      .set(headers(token))
      .set({
        "X-Purchase-Version": "1",
        "X-Method-Id": e.method,
        "X-Amount": "20.50",
        "X-Reference": reference,
        "X-Operation-At": opensAt,
      })
      .type("image/png")
      .send(file)
      .expect(201);
    const attempt = (await store.one<{ id: string }>(
      "SELECT id FROM payment_attempts WHERE purchase_id=$1",
      p,
    ))!;
    const v = {
      purchaseId: p,
      attemptId: attempt.id,
      movementId: m.id as string,
      purchaseVersion: 2,
      version: 1,
      movementVersion: 1,
      idempotencyKey: randomUUID() as string,
      reason: "STATEMENT_CHECKED" as const,
    };
    return { e, form, v, token, file };
  }
  const approve = (body: object, token = owner) =>
    post("payments/approve", body, token);
  const summary11 = async (path: string) =>
    (await get(path + "/financial-summary").expect(200)).body.data;
  it("MP11 verifies RBAC, exact approvals, durable idempotency and cross-order reuse", async () => {
    const { e, v, form } = await financial("finmanual");
    await approve(v, operator).expect(403);
    await post("payment-movements", form, operator).expect(403);
    await get("payment-movements", auditor).expect(403);
    await approve({ ...v, validated: true }).expect(400);
    await approve({ ...v, version: 7 }).expect(409);
    expect(
      (await post("payment-movements", form).expect(200)).body.data.id,
    ).toBe(v.movementId);
    await post("payment-movements", { ...form, amount: "2.00" }).expect(409);
    expect(
      (
        await post("payments/reconcile", {
          ...v,
          idempotencyKey: randomUUID(),
        }).expect(200)
      ).body.data.classification,
    ).toBe("MATCHED");
    const [a, b] = await Promise.all([
      approve(v).expect(200),
      approve(v).expect(200),
    ]);
    expect(a.body.data).toEqual(b.body.data);
    expect(a.body.data.approvalId).toBeTruthy();
    await approve({ ...v, reason: "PROVIDER_PORTAL_CHECKED" }).expect(409);
    expect(
      (await approve({ ...v, idempotencyKey: randomUUID() }).expect(200)).body
        .data.classification,
    ).toBe("DUPLICATE");
    const other = await financial("finother");
    expect(
      (await approve({ ...other.v, movementId: v.movementId }).expect(200)).body
        .data.classification,
    ).toBe("DUPLICATE");
    expect(await summary11(e.path)).toMatchObject({
      confirmedPurchases: 1,
      acceptedPayments: 1,
      confirmedAmounts: { PEN: "20.50" },
      assignedTickets: 2,
    });
    expect(
      await store.rows(
        "SELECT id FROM domain_events WHERE purchase_id=$1",
        v.purchaseId,
      ),
    ).toHaveLength(1);
    await expect(
      financeDown({ context: store.db.getQueryInterface() }),
    ).rejects.toThrow(/history/);
    vi.restoreAllMocks();
  }, 25000);
  it("MP11 isolates feed policy, races both paths and registers exact LEGACY rights", async () => {
    const { e, v } = await financial("finauto", { legacy: true, auto: true });
    const feed = {
      source: "TEST_FEED" as const,
      authenticated: true,
      enabled: true,
    };
    await expect(
      decide(store, { ...feed, enabled: false }, randomUUID(), v),
    ).rejects.toThrow();
    await expect(
      decide(store, { ...feed, authenticated: false }, randomUUID(), v),
    ).rejects.toThrow();
    const [automatic, manual] = await Promise.all([
      decide(store, feed, randomUUID(), v),
      approve({ ...v, idempotencyKey: randomUUID() }).expect(200),
    ]);
    expect(
      [automatic, manual.body.data].filter((x) => x.approvalId),
    ).toHaveLength(1);
    expect(await summary11(e.path)).toMatchObject({
      acceptedPayments: 1,
      pendingLegacyRights: 1,
      pendingLegacyUnits: 2,
      assignedTickets: 0,
    });
    const second = await financial("finfeed", { auto: true });
    expect(await decide(store, feed, randomUUID(), second.v)).toMatchObject({
      classification: "MATCHED",
    });
    vi.restoreAllMocks();
  }, 25000);
  it("MP11 preserves mismatches, ambiguous references and review history", async () => {
    const { v, form } = await financial("finwrong");
    for (const [patch, reason] of [
      [{ amount: "1.00" }, "AMOUNT_MISMATCH"],
      [{ currency: "USD" }, "AMOUNT_MISMATCH"],
      [{ destination: "OTHER" }, "DESTINATION_MISMATCH"],
      [{}, "AMBIGUOUS"],
    ] as const) {
      const movementId = (
        await post("payment-movements", {
          ...form,
          ...patch,
          externalId: randomUUID(),
        }).expect(200)
      ).body.data.id;
      const body = { ...v, movementId, idempotencyKey: randomUUID() };
      expect((await approve(body).expect(200)).body.data.classification).toBe(
        reason,
      );
      await approve(body).expect(200);
    }
    const items = (
      await get("payment-cases?purchaseId=" + v.purchaseId).expect(200)
    ).body.data.items;
    expect(items).toHaveLength(4);
    const path = "payment-cases/" + items[0].id + "/resolve";
    await post(path, { version: 1, action: "CLAIM" }).expect(200);
    await post(path, { version: 2, action: "ESCALATED_FOR_REFUND" }).expect(
      200,
    );
    const shared = await financial("finshared", { shared: true });
    await financial("finshareb", { shared: true });
    expect((await approve(shared.v).expect(200)).body.data.classification).toBe(
      "AMBIGUOUS",
    );
    vi.restoreAllMocks();
  }, 25000);
  it("MP17 keeps one transfer to one payment and applies tolerance only to people", async () => {
    // Provider scope: the same operation number on two channels is not a clash.
    const first = await financial("finscope");
    const elsewhere = { ...first.form, channel: "YAPE" };
    const again = (await post("payment-movements", elsewhere).expect(200)).body
      .data.id;
    expect(again).not.toBe(first.v.movementId);
    // Yet the same transfer typed twice goes to a person.
    expect((await approve(first.v).expect(200)).body.data.classification).toBe(
      "AMBIGUOUS",
    );

    const late = await financial("fintolerance");
    const shifted = (
      await post("payment-movements", {
        ...late.form,
        externalId: randomUUID(),
        reference: late.form.reference,
        operationAt: new Date(
          Date.parse(late.form.operationAt) - 23000,
        ).toISOString(),
      }).expect(200)
    ).body.data.id;
    await unprotected(async () => {
      await store.rows(
        "DELETE FROM payment_reconciliation_cases WHERE movement_id=$1 RETURNING id",
        late.v.movementId,
      );
      await store.rows(
        "DELETE FROM payment_movements WHERE id=$1 RETURNING id",
        late.v.movementId,
      );
    });
    const body = { ...late.v, movementId: shifted };
    expect((await approve(body).expect(200)).body.data.classification).toBe(
      "UNMATCHED",
    );
    const actor = await new Tokens(Buffer.from(config.JWT_SECRET, "hex")).read(
      owner.replace("Bearer ", ""),
    );
    expect(
      await decide(store, { actor, toleranceSeconds: 30 }, randomUUID(), {
        ...body,
        movementVersion: 2,
        idempotencyKey: randomUUID(),
      }),
    ).toMatchObject({ classification: "MATCHED", timeToleranceSeconds: 30 });
    vi.restoreAllMocks();
  }, 25000);
  it("MP17 accepts a corrected resubmission of the rejected receipt", async () => {
    const { v, e, file, token, form } = await financial("finresubmit");
    const item = "purchases/" + v.purchaseId + "/attempts/" + v.attemptId;
    await post(item + "/review", { version: 1 }).expect(200);
    await post(item + "/reject", {
      version: 2,
      reason: "INVALID_REFERENCE",
    }).expect(200);
    const order = await store.one<{ version: number }>(
      "SELECT version FROM purchases WHERE id=$1",
      v.purchaseId,
    );
    await api()
      .post(customer + "/purchases/" + v.purchaseId + "/attempts")
      .set(headers(token))
      .set({
        "X-Purchase-Version": String(order!.version),
        "X-Method-Id": e.method,
        "X-Amount": "20.50",
        "X-Reference": form.reference,
        "X-Operation-At": form.operationAt,
      })
      .type("image/png")
      .send(file)
      .expect(201);
    const retry = (await store.one<{ id: string; purchase: number }>(
      "SELECT a.id,p.version purchase FROM payment_attempts a JOIN purchases p ON p.id=a.purchase_id WHERE a.purchase_id=$1 AND a.status='SUBMITTED'",
      v.purchaseId,
    ))!;
    const result = await approve({
      ...v,
      attemptId: retry.id,
      purchaseVersion: retry.purchase,
      idempotencyKey: randomUUID(),
    }).expect(200);
    expect(result.body.data.classification).toBe("MATCHED");
    vi.restoreAllMocks();
  }, 25000);
  it("MP11 rolls back ticket failure, protects closed review and rejects frozen or released purchases", async () => {
    const { e, v } = await financial("finrollback");
    await store.db.query(
      "CREATE FUNCTION stop_ticket() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'simulated failure'; END $$",
    );
    await store.rows(
      "CREATE TRIGGER stop_ticket BEFORE INSERT ON raffle_tickets FOR EACH ROW EXECUTE FUNCTION stop_ticket()",
    );
    try {
      await approve(v).expect(500);
    } finally {
      await store.rows("DROP TRIGGER stop_ticket ON raffle_tickets");
    }
    expect(
      (await get("payment-movements/" + v.movementId).expect(200)).body.data
        .status,
    ).toBe("UNMATCHED");
    expect(await summary11(e.path)).toMatchObject({
      acceptedPayments: 0,
      assignedTickets: 0,
      pendingPayments: 1,
    });
    expect(
      await store.rows(
        "SELECT id FROM domain_events WHERE purchase_id=$1",
        v.purchaseId,
      ),
    ).toHaveLength(0);
    time(closesAt);
    await store.rows(
      "UPDATE raffle_events SET state='SALES_CLOSED' WHERE id=$1 RETURNING id",
      e.id,
    );
    expect((await approve(v).expect(200)).body.data.approvalId).toBeTruthy();
    const frozen = await financial("finfrozen");
    await store.rows(
      "UPDATE raffle_events SET state='READY_TO_DRAW' WHERE id=$1 RETURNING id",
      frozen.e.id,
    );
    expect((await approve(frozen.v).expect(200)).body.data.classification).toBe(
      "LATE_PAYMENT",
    );
    const late = await financial("finlate");
    await store.rows(
      "UPDATE purchase_reservations SET released_at=now() WHERE purchase_id=$1 RETURNING id",
      late.v.purchaseId,
    );
    await store.rows(
      "UPDATE purchases SET status='EXPIRED' WHERE id=$1 RETURNING id",
      late.v.purchaseId,
    );
    expect((await approve(late.v).expect(200)).body.data.classification).toBe(
      "LATE_PAYMENT",
    );
    await late.e
      .buy(await late.e.guest(), late.e.payload("full@example.test", 2))
      .expect(201);
    expect(
      (
        await approve({
          ...late.v,
          movementVersion: 2,
          idempotencyKey: randomUUID(),
        }).expect(200)
      ).body.data.classification,
    ).toBe("CAPACITY_CONFLICT");
    expect(
      compatible(
        {
          capacity: 10000,
          ticketMode: "INCREMENTAL_POOL",
          blockSize: 1,
          refillThreshold: 0,
        },
        64,
      ),
    ).toBe(false);
    expect(
      compatible(
        {
          capacity: 10000,
          ticketMode: "INCREMENTAL_POOL",
          blockSize: 5001,
          refillThreshold: 0,
        },
        2,
      ),
    ).toBe(false);
    vi.restoreAllMocks();
  }, 30000);
  it("MP11 serializes two authorized reviewers with different keys", async () => {
    const { v, e } = await financial("finrace");
    await store.rows(
      "INSERT INTO role_permissions VALUES('auditor','payment.approve') RETURNING role",
    );
    try {
      const results = await Promise.all([
        approve(v).expect(200),
        approve({ ...v, idempotencyKey: randomUUID() }, auditor).expect(200),
      ]);
      expect(results.map((x) => x.body.data.classification).sort()).toEqual([
        "DUPLICATE",
        "MATCHED",
      ]);
      expect(await summary11(e.path)).toMatchObject({
        acceptedPayments: 1,
        assignedTickets: 2,
      });
    } finally {
      await store.rows(
        "DELETE FROM role_permissions WHERE role='auditor' AND permission='payment.approve' RETURNING role",
      );
      vi.restoreAllMocks();
    }
  }, 20000);
  it("MP12 scopes recovery to the historical guest channel and purchase", async () => {
    const { e, v, token } = await financial("grantaccess");
    const path = "purchases/" + v.purchaseId,
      url = path + "/tickets";
    expect((await mine(url, token).expect(200)).body.data.tickets).toEqual([]);
    await approve(v).expect(200);
    const before = await mine(url + "?pageSize=1", token).expect(200);
    expect(before.body.data).toMatchObject({
      confirmedAmount: "20.50",
      units: 2,
      status: "CONFIRMED",
    });
    expect(before.body.data.tickets).toHaveLength(1);
    expect(before.headers["cache-control"]).toBe("no-store");
    await mine(url, owner).expect(401);
    await mine(url, await e.guest()).expect(404);
    const code = (await mine(path, token).expect(200)).body.data.code;
    await store.rows(
      "UPDATE guest_sessions SET expires_at=now()-interval '1 minute' WHERE id=(SELECT guest_id FROM purchases WHERE id=$1) RETURNING id",
      v.purchaseId,
    );
    await mine(url, token).expect(401);
    const generic = await send("access/request", {
      code: randomUUID(),
      channel: "EMAIL_OTP",
    }).expect(202);
    await send("access/request", {
      code,
      channel: "EMAIL_OTP",
      destination: "other@example.test",
    }).expect(400);
    for (const channel of ["EMAIL_LINK", "EMAIL_OTP", "SMS_OTP"]) {
      await store.rows(
        "UPDATE verification_challenges SET created_at=now()-interval '16 minutes' WHERE created_at>now()-interval '15 minutes' RETURNING id",
      );
      proof = "";
      const body = { code, channel };
      const response = await send("access/request", body).expect(202);
      await drain();
      expect(response.body.data).toEqual(generic.body.data);
      expect(proof).toHaveLength(channel === "EMAIL_LINK" ? 43 : 6);
      await mine("access/exchange", token).expect(404);
      const result = (
        await send("access/exchange", { ...body, proof }).expect(200)
      ).body.data;
      const credential = "Purchase " + result.token;
      await send("access/exchange", { ...body, proof }).expect(401);
      await mine("purchases/" + randomUUID() + "/tickets", credential).expect(
        404,
      );
      await mine("purchases", credential).expect(401);
      expect(
        (await mine(url, credential).expect(200)).body.data.tickets,
      ).toHaveLength(2);
      if (channel === "EMAIL_LINK")
        await store.rows(
          "UPDATE purchase_access_grants SET created_at=now()-interval '20 minutes',expires_at=now()-interval '1 minute' WHERE purchase_id=$1 RETURNING id",
          v.purchaseId,
        );
      else await send(path + "/revoke-access", {}, credential).expect(202);
      await mine(url, credential).expect(404);
    }
    expect(
      await store.rows(
        "SELECT id FROM audit_logs WHERE resource_type='purchase_access' AND resource_id=$1",
        v.purchaseId,
      ),
    ).toHaveLength(8);
    vi.restoreAllMocks();
  }, 25000);
  it("MP12 checks account ownership, persists events, retries safely and protects financial state", async () => {
    const { e, v, token } = await financial("notifytest");
    await approve(v).expect(200);
    const path = "purchases/" + v.purchaseId;
    const email = (await store.one<{ email: string }>(
      "SELECT email FROM customers c JOIN purchases p ON p.customer_id=c.id WHERE p.id=$1",
      v.purchaseId,
    ))!.email;
    const member = await signup(email);
    await mine(path + "/tickets", member.token).expect(404);
    await advanceDeliveryWindow();
    await send(
      path + "/claim/request",
      { channel: "EMAIL_OTP" },
      member.token,
    ).expect(202);
    await send(
      path + "/claim/confirm",
      { channel: "EMAIL_OTP", proof },
      member.token,
    ).expect(200);
    await mine(path + "/tickets", token).expect(401);
    expect(
      (await mine(path + "/tickets", member.token).expect(200)).body.data
        .tickets,
    ).toHaveLength(2);
    await Promise.all([consumeEvents(store), consumeEvents(store)]);
    await store.rows(
      "UPDATE domain_events SET status='PENDING' WHERE purchase_id=$1 RETURNING id",
      v.purchaseId,
    );
    await consumeEvents(store);
    const list = async () =>
      (await get("deliveries?eventId=" + e.id).expect(200)).body.data.items;
    expect(await list()).toHaveLength(2);
    await get("deliveries", operator).expect(403);
    await dispatch(store);
    const item = (await list())[0];
    expect(item.status).toBe("DISABLED");
    await get("deliveries/summary?status=DISABLED").expect(200);
    const target = "deliveries/" + item.id;
    await post(target + "/retry", { version: item.version }, operator).expect(
      403,
    );
    await post(target + "/retry", { version: item.version }).expect(200);
    await post(target + "/retry", { version: item.version }).expect(409);
    await dispatch(store, {
      kind: "test",
      send: async () => ({ outcome: "TEMPORARY" }),
    });
    expect((await get(target).expect(200)).body.data.history[0].outcome).toBe(
      "TEMPORARY",
    );
    await store.rows(
      "UPDATE notification_deliveries SET next_attempt_at=now() WHERE id=$1 RETURNING id",
      item.id,
    );
    await dispatch(store, {
      kind: "test",
      send: async () => ({ outcome: "SENT", externalId: "test_delivery" }),
    });
    expect((await get(target).expect(200)).body.data.status).toBe("SENT");
    const body = { idempotencyKey: randomUUID() };
    await send(path + "/resend", body, member.token).expect(202);
    await send(path + "/resend", body, member.token).expect(202);
    expect(await list()).toHaveLength(3);
    await dispatch(store, {
      kind: "test",
      send: async () => {
        await store.rows(
          "UPDATE notification_deliveries SET lease_until=now()-interval '1 minute' WHERE status='SENDING' RETURNING id",
        );
        await recoverInterrupted(store);
        return { outcome: "SENT", externalId: "late" };
      },
    });
    expect((await list())[0].status).toBe("UNCERTAIN");
    expect(await summary11(e.path)).toMatchObject({
      assignedTickets: 2,
      acceptedPayments: 1,
    });
    await expect(
      deliveryDown({ context: store.db.getQueryInterface() }),
    ).rejects.toThrow(/history/);
    vi.restoreAllMocks();
  }, 25000);
  it("MP12 distinguishes a LEGACY right from issued numbers", async () => {
    const { e, v, token } = await financial("deliveryold", { legacy: true });
    await approve(v).expect(200);
    const url = "purchases/" + v.purchaseId + "/tickets";
    expect((await mine(url, token).expect(200)).body.data).toMatchObject({
      tickets: [],
      legacyPending: 2,
      ticketMode: "LEGACY",
    });
    await consumeEvents(store);
    expect(await legacyReady(store, v.purchaseId)).toHaveLength(0);
    await store.rows(
      "UPDATE raffle_events SET state='RECONCILING' WHERE id=$1 RETURNING id",
      e.id,
    );
    const key = randomUUID();
    for (const action of ["prepare", "run"] as const)
      await store.atomic((tx) =>
        TicketEngine.legacySegment(
          tx,
          e.id,
          v.purchaseId,
          key,
          2,
          trace,
          action,
        ),
      );
    expect(await legacyReady(store, v.purchaseId)).toHaveLength(1);
    expect(await legacyReady(store, v.purchaseId)).toHaveLength(0);
    expect((await mine(url, token).expect(200)).body.data.tickets).toHaveLength(
      2,
    );
    await dispatch(store, {
      kind: "test",
      send: async () => ({ outcome: "PERMANENT" }),
    });
    expect((await mine(url, token).expect(200)).body.data.deliveryStatus).toBe(
      "PERMANENT",
    );
    vi.restoreAllMocks();
  }, 20000);
  const closing = (version: number) => ({
    version,
    reason: "Conciliación revisada",
  });
  async function closeSales(path: string) {
    time(closesAt);
    await post(path + "/close", { version: 8 }).expect(200);
    await post(path + "/closing/reconcile", closing(9)).expect(200);
    return path + "/closing";
  }
  it("MP13 blocks pending reviews, seals an exact snapshot and draws once", async () => {
    const { e, v } = await financial("drawinternal");
    const root = await closeSales(e.path);
    await post(root + "/freeze", closing(10), operator).expect(403);
    await post(root + "/freeze", closing(10)).expect(409);
    const responses = await Promise.all([
      approve(v).expect(200),
      post(root + "/freeze", closing(10)),
    ]);
    if (responses[1].status === 409)
      await post(root + "/freeze", closing(10)).expect(200);
    const report = (await get(root).expect(200)).body.data;
    expect(report.snapshot.quantity).toBe(2);
    const ids = await store.rows<{ id: string; code: string }>(
      "SELECT id,code FROM raffle_tickets WHERE event_id=$1 AND status='ASSIGNED' ORDER BY id",
      e.id,
    );
    expect(report.snapshot.hash).toBe(
      createHash("sha256")
        .update(ids.map((t) => t.id + ":" + t.code).join(","))
        .digest("hex"),
    );
    await post(root + "/draw", closing(11)).expect(409);
    time(drawAt);
    const outcomes = await Promise.all([
      post(root + "/draw", closing(11)),
      post(root + "/draw", closing(11)),
    ]);
    expect(outcomes.map((x) => x.status).sort()).toEqual([200, 409]);
    const result = (await read("raffles/" + e.code + "/results").expect(200))
      .body.data.items[0];
    expect(Object.keys(result).sort()).toEqual(["drawnAt", "prize", "ticket"]);
    expect(ids.map((x) => x.code)).toContain(result.ticket);
    await expect(
      store.rows(
        "UPDATE raffle_results SET ticket_id=NULL WHERE event_id=$1 RETURNING id",
        e.id,
      ),
    ).rejects.toThrow();
    await expect(
      store.rows(
        "DELETE FROM raffle_eligible WHERE event_id=$1 RETURNING ticket_id",
        e.id,
      ),
    ).rejects.toThrow();
    await get(root + "/results.csv", operator).expect(403);
    await get(root + "/results.csv").expect(200);
    expect(csvCell("  =1+2")).toContain("'  =");
    expect(
      await store.rows(
        "SELECT id FROM audit_logs WHERE resource_type='raffle_closing'",
      ),
    ).not.toHaveLength(0);
    vi.restoreAllMocks();
  }, 25000);
  it("MP13 reconciles LEGACY segments and queues the final delivery once", async () => {
    const { e, v } = await financial("drawlegacy", { legacy: true });
    await approve(v).expect(200);
    const root = await closeSales(e.path);
    const segment = {
      ...closing(10),
      purchaseId: v.purchaseId,
      batchId: randomUUID(),
      quantity: 1,
    };
    await Promise.all([
      post(root + "/legacy", segment).expect(200),
      post(root + "/legacy", segment).expect(200),
    ]);
    await post(root + "/freeze", closing(10)).expect(409);
    await post(root + "/legacy", { ...segment, batchId: randomUUID() }).expect(
      200,
    );
    await post(root + "/freeze", closing(10)).expect(200);
    expect(
      await store.rows(
        "SELECT id FROM notification_deliveries WHERE purchase_id=$1 AND kind='LEGACY_AVAILABLE'",
        v.purchaseId,
      ),
    ).toHaveLength(1);
    vi.restoreAllMocks();
  }, 25000);
  it("MP14 issues authorized LEGACY segments through the worker exactly once", async () => {
    const { e, v } = await financial("autolegacy", { legacy: true });
    await approve(v).expect(200);
    await closeSales(e.path);
    await api()
      .patch(base + "/automation/ticket.legacy")
      .set(headers())
      .send({
        version: 1,
        reason: "Prueba sintetica",
        enabled: true,
        confirmSensitive: true,
      })
      .expect(200);
    const run = async (batchId: string) => {
      const id = (
        await post("automation/ticket.legacy/run", {
          version: 2,
          reason: "Emision autorizada",
          payload: {
            eventId: e.id,
            purchaseId: v.purchaseId,
            batchId,
            quantity: 1,
            authorization: "Autorizacion sintetica",
          },
        }).expect(201)
      ).body.data.id;
      await new Worker(store, { codes: ["ticket.legacy"] }).once();
      expect(
        await store.one("SELECT status FROM automation_jobs WHERE id=$1", id),
      ).toEqual({ status: "COMPLETED" });
      return store.one(
        "SELECT emitted FROM ticket_entitlements WHERE purchase_id=$1",
        v.purchaseId,
      );
    };
    const batch = randomUUID();
    expect(await run(batch)).toEqual({ emitted: 1 });
    expect(await run(batch)).toEqual({ emitted: 1 });
    expect(await run(randomUUID())).toEqual({ emitted: 2 });
    expect(
      await store.rows(
        "SELECT id FROM notification_deliveries WHERE purchase_id=$1 AND kind='LEGACY_AVAILABLE'",
        v.purchaseId,
      ),
    ).toHaveLength(1);
    vi.restoreAllMocks();
  }, 25000);
  it("MP13 keeps external evidence pending without a published mapping", async () => {
    const { e, v } = await financial("drawexternal", { external: true });
    await approve(v).expect(200);
    const root = await closeSales(e.path);
    await post(root + "/freeze", closing(10)).expect(200);
    time(drawAt);
    await post(root + "/draw", closing(11)).expect(409);
    const entry = {
      ...closing(11),
      source: "https://example.test/result",
      prizeId: e.prizeId,
      reference: "DEMO-1",
      evidence: "DEMO-REF",
      occurredAt: drawAt,
    };
    await post(root + "/external", entry).expect(200);
    await post(root + "/external", entry).expect(409);
    await read("raffles/" + e.code + "/results").expect(404);
    expect((await get(root)).body.data.results[0].algorithm).toBe(
      "EXTERNAL_PENDING",
    );
    vi.restoreAllMocks();
  }, 20000);
  it("MP13 resumes imports, keeps manual edits and verifies media", async () => {
    expect((await importCatalog(store, 2)).created).toBe(2);
    await store.rows(
      "UPDATE brands SET description='Editorial' WHERE slug='honda' RETURNING id",
    );
    expect((await importCatalog(store)).created).toBe(149);
    expect((await importCatalog(store)).created).toBe(0);
    expect((await importCatalog(store, 50, true)).created).toBe(18);
    expect((await importCatalog(store, 50, true)).created).toBe(0);
    expect(
      await store.one("SELECT description FROM brands WHERE slug='honda'"),
    ).toEqual({ description: "Editorial" });
    expect(await integrity(store)).toHaveLength(5);
    await expect(
      demoContent(store, { ...config, NODE_ENV: "production" }, seedOwner),
    ).rejects.toThrow();
    await demoContent(store, config, seedOwner);
    await demoContent(store, config, seedOwner);
    expect(
      await store.rows(
        "SELECT id FROM raffle_events WHERE code=$1 AND state=$2",
        "DEMO-CRT-01",
        "DRAFT",
      ),
    ).toHaveLength(1);
    await expect(
      closingDown({ context: store.db.getQueryInterface() }),
    ).rejects.toThrow(/history/);
  }, 25000);
  const secret = randomUUID();
  const gateway = (lookup?: PaymentProvider["lookup"]) => {
    const provider = new TestProvider(secret, lookup);
    const providers = new Map<string, PaymentProvider>([
      ["TEST", provider],
      ["PAYCAP", paycapStandby],
    ]);
    const app = createApp(config, async () => undefined, undefined, {
      db: store.db,
      storage: disk,
      paymentProviders: providers,
    });
    const deliver = (body: object, code = "test", sign = true) => {
      const at = String(Date.now()),
        raw = JSON.stringify(body);
      return request(app)
        .post(pub + "/providers/" + code + "/events")
        .set("Content-Type", "application/json")
        .set("X-Test-Timestamp", at)
        .set(
          "X-Test-Signature",
          sign ? provider.sign(at, Buffer.from(raw)) : "0".repeat(64),
        )
        .send(raw);
    };
    const process = () =>
      processInbox(store, providers, 50, new AbortController().signal);
    return { providers, deliver, process };
  };
  const notice = (reference: string, extra: object = {}) => ({
    externalId: randomUUID(),
    transactionId: randomUUID(),
    reference,
    channel: "OTHER_MANUAL",
    destination: "DESTINO-PRUEBA",
    amount: "20.50",
    currency: "PEN",
    operationAt: opensAt,
    ...extra,
  });
  const settle = () =>
    reconcilePending(store, 100, new AbortController().signal);
  // Automatic approval requires checked evidence, here fingerprints only.
  const reconcile = async () => {
    await extractPending(
      store,
      new MediaService(store, config, disk),
      undefined,
      100,
      new AbortController().signal,
    );
    return settle();
  };
  // A fixture without a manual movement: the provider notice is the only one.
  async function evidence(code: string, shared = false) {
    const f = await financial(code, { shared });
    await store.rows(
      "UPDATE payment_movements SET status='REVIEW' WHERE id=$1 RETURNING id",
      f.v.movementId,
    );
    await unprotected(() =>
      store.rows(
        "UPDATE payment_movements SET reference=reference||'.MANUAL' WHERE id=$1 RETURNING id",
        f.v.movementId,
      ),
    );
    return f;
  }
  const approvals = async (purchaseId: string) =>
    (
      await store.rows(
        "SELECT id FROM payment_approvals WHERE purchase_id=$1",
        purchaseId,
      )
    ).length;
  const outcomes = async (externalId: string) =>
    (
      await store.rows<{ outcome: string }>(
        `SELECT r.outcome FROM reconciliation_results r JOIN payment_movements m ON m.id=r.movement_id
 WHERE m.external_id=$1 ORDER BY r.outcome`,
        externalId,
      )
    ).map((r) => r.outcome);
  it("MP15 authenticates, deduplicates and reconciles a provider notice exactly once", async () => {
    const { e, form, v } = await evidence("payauto");
    const g = gateway(),
      event = notice(form.reference);
    await g.deliver(event, "test", false).expect(401);
    expect((await g.deliver(event, "paycap").expect(503)).body.error.code).toBe(
      "PROVIDER_NOT_CONFIGURED",
    );
    expect(
      (await get("payment-providers").expect(200)).body.data.items,
    ).toEqual([
      {
        code: "PAYCAP",
        status: "DISABLED",
        reason: "PROVIDER_NOT_CONFIGURED",
        capabilities: [],
      },
    ]);
    expect(() =>
      parseConfig({ ...process.env, PAYCAP_ENABLED: "true" }),
    ).toThrow(/PAYCAP_ENABLED/);
    await g.deliver(event, "other").expect(404);
    await g.deliver({ ...event, extra: "x" }).expect(400);
    await g.deliver({ ...event, amount: 20.5 }).expect(400);
    const first = (await g.deliver(event).expect(202)).body.data;
    const again = (await g.deliver(event).expect(202)).body.data;
    expect(again).toEqual({ id: first.id, duplicate: true });
    await g.deliver({ ...event, amount: "99.00" }).expect(409);
    await g.process();
    await g.process();
    await settle();
    expect(await outcomes(event.transactionId)).toEqual(["REVIEW_REQUIRED"]);
    expect(await approvals(v.purchaseId)).toBe(0);
    // The same transaction under a new event identifier adds nothing.
    await g.deliver({ ...event, externalId: randomUUID() }).expect(202);
    expect(await g.process()).toMatchObject({ processed: 1, review: 0 });
    await reconcile();
    await Promise.all([settle(), settle()]);
    await reconcile();
    expect(await approvals(v.purchaseId)).toBe(1);
    expect(await outcomes(event.transactionId)).toEqual(["VERIFIED_MATCH"]);
    expect(await summary11(e.path)).toMatchObject({
      acceptedPayments: 1,
      assignedTickets: 2,
    });
    // A crash after the business commit leaves no explanation: it is restored
    // without a second approval or new tickets.
    await store.rows(
      "DELETE FROM reconciliation_results WHERE purchase_id=$1 RETURNING id",
      v.purchaseId,
    );
    await reconcile();
    expect(await outcomes(event.transactionId)).toEqual(["VERIFIED_MATCH"]);
    expect(await approvals(v.purchaseId)).toBe(1);
    expect(await summary11(e.path)).toMatchObject({ assignedTickets: 2 });
    const listed = (
      await get(
        "reconciliation-results?status=VERIFIED_MATCH&provider=TEST",
      ).expect(200)
    ).body.data.items;
    expect(listed.map((x: { purchaseId: string }) => x.purchaseId)).toContain(
      v.purchaseId,
    );
    const stored = (await get("provider-events/" + first.id).expect(200)).body
      .data;
    expect(stored.status).toBe("PROCESSED");
    expect(stored.history).toHaveLength(1);
    expect(JSON.stringify(stored)).not.toContain("DESTINO-PRUEBA");
    await get("provider-events", operator).expect(403);
    await get("reconciliation-results", auditor).expect(403);
    await expect(
      reconciliationDown({ context: store.db.getQueryInterface() }),
    ).rejects.toThrow(/history/);
    vi.restoreAllMocks();
  }, 30000);
  it("MP15 never approves mismatches, shared references, closed orders or unconfirmed notices", async () => {
    const g = gateway();
    const wrong = await evidence("paywrong");
    const low = notice(wrong.form.reference, { amount: "20.00" });
    const dollars = notice(wrong.form.reference, { currency: "USD" });
    const lost = notice(randomUUID().toUpperCase());
    await store.rows(
      "UPDATE payment_methods SET active=(id=$1) RETURNING id",
      wrong.e.method,
    );
    for (const event of [low, lost, dollars])
      await g.deliver(event).expect(202);
    await g.process();
    await store.rows("UPDATE payment_methods SET active=true RETURNING id");
    await reconcile();
    expect(await outcomes(low.transactionId)).toEqual(["REVIEW_REQUIRED"]);
    expect(await outcomes(lost.transactionId)).toEqual(["NO_MATCH"]);
    expect(await approvals(wrong.v.purchaseId)).toBe(0);
    // Reusing a transaction identifier with other data is never applied.
    await g
      .deliver({ ...low, externalId: randomUUID(), amount: "20.50" })
      .expect(202);
    expect(await g.process()).toMatchObject({ review: 1, processed: 0 });
    const a = await evidence("payshareda"),
      b = await evidence("paysharedb");
    await store.rows(
      "UPDATE payment_attempts SET reference=(SELECT reference FROM payment_attempts WHERE id=$2) WHERE id=$1 RETURNING id",
      b.v.attemptId,
      a.v.attemptId,
    );
    const shared = notice(a.form.reference);
    await g.deliver(shared).expect(202);
    await g.process();
    await reconcile();
    const both = await outcomes(shared.transactionId);
    expect(both.every((x) => x !== "VERIFIED_MATCH")).toBe(true);
    expect(await approvals(a.v.purchaseId)).toBe(0);
    expect(await approvals(b.v.purchaseId)).toBe(0);
    const expired = await evidence("payexpired");
    await store.rows(
      "UPDATE purchases SET status='EXPIRED',version=version+1 WHERE id=$1 RETURNING id",
      expired.v.purchaseId,
    );
    const late = notice(expired.form.reference);
    await g.deliver(late).expect(202);
    await g.process();
    await reconcile();
    expect(await outcomes(late.transactionId)).toEqual(["REVIEW_REQUIRED"]);
    expect(await approvals(expired.v.purchaseId)).toBe(0);
    vi.restoreAllMocks();
  }, 60000);
  it("MP15 keeps uncertain provider outcomes for an operator and fences lost leases", async () => {
    let fail = true;
    const g = gateway(async () => {
      if (fail) throw Error("timeout");
      return "CONFIRMED";
    });
    const f = await evidence("paylease");
    const event = notice(f.form.reference);
    const id = (await g.deliver(event).expect(202)).body.data.id;
    expect(await g.process()).toMatchObject({ uncertain: 1 });
    expect(await g.process()).toMatchObject({ uncertain: 0, processed: 0 });
    fail = false;
    const version = (await get("provider-events/" + id).expect(200)).body.data
      .version;
    await post(
      "provider-events/" + id + "/retry",
      { version },
      operator,
    ).expect(403);
    await post("provider-events/" + id + "/retry", { version }).expect(200);
    await post("provider-events/" + id + "/retry", { version }).expect(409);
    expect(await g.process()).toMatchObject({ processed: 1 });
    await store.rows(
      "UPDATE automation_definitions SET enabled=true,next_run_at=clock_timestamp()-interval '1 minute' WHERE code='payment.reconcile' RETURNING code",
    );
    await schedule(store);
    const lease = (await claim(store, "lost-worker", ["payment.reconcile"]))!;
    await store.rows(
      "UPDATE automation_jobs SET lease_until=clock_timestamp()-interval '1 second' WHERE id=$1 RETURNING id",
      lease.job.id,
    );
    await expect(
      handlers["payment.reconcile"]!({
        store,
        lease,
        requestId: randomUUID(),
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow(LeaseLostError);
    expect(await approvals(f.v.purchaseId)).toBe(0);
    const [, manual] = await Promise.all([
      reconcile(),
      post("payments/approve", {
        ...f.v,
        movementId: (await store.one<{ id: string }>(
          "SELECT id FROM payment_movements WHERE external_id=$1",
          event.transactionId,
        ))!.id,
      }),
    ]);
    expect([200, 409]).toContain(manual.status);
    expect(await approvals(f.v.purchaseId)).toBe(1);
    expect(await summary11(f.e.path)).toMatchObject({ assignedTickets: 2 });
    vi.restoreAllMocks();
  }, 40000);
  // A provider notice with checked evidence and one queued reconciliation job.
  const reconciliationReady = async (code: string) => {
    const g = gateway();
    const f = await evidence(code);
    const event = notice(f.form.reference);
    await g.deliver(event).expect(202);
    await g.process();
    await extractPending(
      store,
      new MediaService(store, config, disk),
      undefined,
      100,
      new AbortController().signal,
    );
    await store.rows(
      `UPDATE automation_jobs SET status='COMPLETED',finished_at=coalesce(finished_at,clock_timestamp()),
 lease_token=NULL,lease_until=NULL,deadline_at=NULL WHERE definition_code='payment.reconcile' AND status IN ('PENDING','RETRY','RUNNING') RETURNING id`,
    );
    await store.rows(
      "UPDATE automation_definitions SET enabled=true,next_run_at=clock_timestamp()-interval '1 day'*random() WHERE code='payment.reconcile' RETURNING code",
    );
    await schedule(store);
    return f;
  };
  const expireLease = (id: string) =>
    store.rows(
      "UPDATE automation_jobs SET lease_until=clock_timestamp()-interval '1 second' WHERE id=$1 RETURNING id",
      id,
    );
  const takeOver = async (id: string) => {
    await recover(store);
    await store.rows(
      "UPDATE automation_jobs SET run_after=clock_timestamp() WHERE id=$1 RETURNING id",
      id,
    );
  };
  const allocation = async (purchaseId: string) => ({
    approvals: await approvals(purchaseId),
    tickets: (
      await store.rows(
        "SELECT id FROM raffle_tickets WHERE purchase_id=$1 AND status='ASSIGNED'",
        purchaseId,
      )
    ).length,
  });
  it("MP16 does not duplicate an allocation when a worker dies after committing", async () => {
    const f = await reconciliationReady("paykill");
    const child = await startChild(
      store,
      "after",
      schemaName,
      "payment.reconcile",
      opensAt,
    );
    await child.kill();
    const once = await allocation(f.v.purchaseId);
    expect(once).toEqual({ approvals: 1, tickets: 2 });
    const id = child.first.jobId;
    expect(
      await store.one("SELECT status FROM automation_jobs WHERE id=$1", id),
    ).toEqual({ status: "RUNNING" });
    await expireLease(id);
    await takeOver(id);
    await new Worker(store, { codes: ["payment.reconcile"] }).once();
    expect(
      await store.one("SELECT status FROM automation_jobs WHERE id=$1", id),
    ).toEqual({ status: "COMPLETED" });
    expect(await allocation(f.v.purchaseId)).toEqual(once);
    vi.restoreAllMocks();
  }, 60000);
  it("MP16 fences the original worker after its lease is taken over", async () => {
    const f = await reconciliationReady("paystale");
    const child = await startChild(
      store,
      "stale",
      schemaName,
      "payment.reconcile",
      opensAt,
    );
    const id = child.first.jobId;
    await expireLease(id);
    await takeOver(id);
    const next = (await claim(store, "successor", ["payment.reconcile"]))!;
    expect(next.job.id).toBe(id);
    const done = child.receive();
    child.send("go");
    expect(await done).toMatchObject({
      error: "LeaseLostError",
      settled: "LOST",
    });
    await child.kill();
    expect(await allocation(f.v.purchaseId)).toEqual({
      approvals: 0,
      tickets: 0,
    });
    await handlers["payment.reconcile"]!({
      store,
      lease: next,
      requestId: randomUUID(),
      signal: new AbortController().signal,
    });
    await settleJob(store, next, "COMPLETED");
    expect(await allocation(f.v.purchaseId)).toEqual({
      approvals: 1,
      tickets: 2,
    });
    vi.restoreAllMocks();
  }, 60000);
  it("MP16 recovers purchase notifications only when that cannot duplicate them", async () => {
    const row = (await store.one<{ id: string }>(
      "SELECT id FROM notification_deliveries ORDER BY created_at,id LIMIT 1",
    ))!;
    const set = async (status: string) =>
      (await store.one<{ version: number }>(
        "UPDATE notification_deliveries SET status=$2,attempts=1,lease_until=NULL,next_attempt_at=NULL,sent_at=CASE WHEN $2='SENT' THEN clock_timestamp() END,version=version+1 WHERE id=$1 RETURNING version",
        row.id,
        status,
      ))!.version;
    const ask = async (version: number, extra: object = {}) =>
      (
        await post("operations/recovery", {
          targetType: "NOTIFICATION",
          targetId: row.id,
          version,
          reason: "Revision operativa",
          idempotencyKey: randomUUID(),
          ...extra,
        })
      ).body.data.resultCode;
    expect(await ask(await set("SENT"))).toBe("ALREADY_DELIVERED");
    expect(await ask(await set("PERMANENT"))).toBe("PERMANENT_FAILURE");
    const version = await set("UNCERTAIN");
    expect(await ask(version)).toBe("CONFIRMATION_REQUIRED");
    expect(await ask(version + 1, { confirmNotDelivered: true })).toBe(
      "STALE_VERSION",
    );
    expect(await ask(version, { confirmNotDelivered: true })).toBe(
      "RECOVERY_SCHEDULED",
    );
    expect(
      await store.one(
        "SELECT status FROM notification_deliveries WHERE id=$1",
        row.id,
      ),
    ).toEqual({ status: "PENDING" });
  }, 30000);
  it("MP15 sends recompressed or contradicting screenshots to a person", async () => {
    const pattern = Buffer.from(
      Array.from({ length: 64 * 64 }, (_, i) => ((i * 37) % 251) ^ (i >> 7)),
    );
    const picture = sharp(pattern, {
      raw: { width: 64, height: 64, channels: 1 },
    });
    const original = await picture.clone().png().toBuffer();
    const recompressed = await picture.clone().jpeg({ quality: 70 }).toBuffer();
    expect(await perceptualHash(original)).not.toBeNull();
    expect(await perceptualHash(bytes)).toBeNull();
    const first = await evidence("paysimilar");
    const media = new MediaService(store, config, disk);
    const engine = {
      name: "synthetic",
      recognize: async () => [
        { text: "S/ 205.00", confidence: 99 },
        { text: "Operación 999999", confidence: 99 },
      ],
    };
    const second = await evidence("paysimilarcopy");
    const images = new Map([
      [first.v.attemptId, original],
      [second.v.attemptId, recompressed],
    ]);
    const spy = vi
      .spyOn(media, "receipt")
      .mockImplementation(async (_, attemptId) => ({
        mime: "image/png",
        data: images.get(attemptId) ?? bytes,
      }));
    await store.rows(
      "DELETE FROM evidence_extractions WHERE attempt_id=$1 RETURNING id",
      first.v.attemptId,
    );
    await extractPending(
      store,
      media,
      engine,
      50,
      new AbortController().signal,
    );
    spy.mockRestore();
    expect(
      await store.one(
        "SELECT count(*)::int n FROM evidence_extractions WHERE attempt_id IN ($1,$2) AND similar_evidence",
        first.v.attemptId,
        second.v.attemptId,
      ),
    ).toEqual({ n: 1 });
    const g = gateway(),
      event = notice(first.form.reference);
    await g.deliver(event).expect(202);
    await g.process();
    await reconcile();
    expect(await outcomes(event.transactionId)).toEqual(["REVIEW_REQUIRED"]);
    expect(await approvals(first.v.purchaseId)).toBe(0);
    vi.restoreAllMocks();
  }, 40000);
  it("MP15 treats OCR as private evidence that never approves", async () => {
    const f = await financial("payocr", { shared: true });
    const copy = await financial("payocrcopy", { shared: true });
    const media = new MediaService(store, config, disk);
    let text = [
      "Yape",
      "S/ 20.50",
      "Nro. de operación 123456",
      "02 ene. 2030 10:15 p. m.",
    ];
    const engine = {
      name: "synthetic",
      recognize: async () => text.map((t) => ({ text: t, confidence: 99 })),
    };
    const run = () =>
      extractPending(store, media, engine, 50, new AbortController().signal);
    await run();
    expect((await run()).completed).toBe(0);
    const row = (await store.one<{ id: string }>(
      "SELECT id FROM evidence_extractions WHERE attempt_id=$1",
      f.v.attemptId,
    ))!;
    const seen = (await get("evidence-extractions/" + row.id).expect(200)).body
      .data;
    expect(seen).toMatchObject({
      status: "COMPLETED",
      duplicateEvidence: true,
      fields: { amount: { value: "20.50" }, reference: { value: "123456" } },
    });
    await get("evidence-extractions", operator).expect(403);
    await get("evidence-extractions", auditor).expect(403);
    await api()
      .get(pub + "/evidence-extractions")
      .expect(404);
    await reconcile();
    expect(await approvals(f.v.purchaseId)).toBe(0);
    expect(await approvals(copy.v.purchaseId)).toBe(0);
    await post("evidence-extractions/" + row.id + "/retry", {}).expect(409);
    text = [];
    const blank = await financial("payblank");
    await run();
    expect(
      await store.one(
        "SELECT status FROM evidence_extractions WHERE attempt_id=$1",
        blank.v.attemptId,
      ),
    ).toEqual({ status: "UNREADABLE" });
    vi.restoreAllMocks();
  }, 40000);
  const voidBody = (version: number) => ({
    version,
    reason: "WRONG_AMOUNT",
    note: "Importe mal digitado del extracto",
  });
  const voidIt = (id: string, version: number, token = owner) =>
    post("payment-movements/" + id + "/void", voidBody(version), token);
  it("MP18 voids only a mistyped, unconsumed movement and keeps its history", async () => {
    vi.spyOn(clock, "now").mockReturnValue(new Date(opensAt));
    const { v, form } = await financial("voidwrong");
    const typo = { ...form, externalId: randomUUID(), amount: "25.50" };
    const wrong = (await post("payment-movements", typo).expect(200)).body.data
      .id as string;
    expect((await approve(v).expect(200)).body.data.classification).toBe(
      "AMBIGUOUS",
    );
    await voidIt(wrong, 1, operator).expect(403);
    await voidIt(wrong, 1, auditor).expect(403);
    await voidIt(wrong, 9).expect(409);
    await post("payment-movements/" + wrong + "/void", {
      ...voidBody(1),
      note: "corto",
    }).expect(400);
    expect((await voidIt(wrong, 1).expect(200)).body.data).toMatchObject({
      status: "VOIDED",
      version: 2,
    });
    await voidIt(wrong, 2).expect(409);
    expect(
      (await get("payment-movements/" + wrong).expect(200)).body.data,
    ).toMatchObject({
      status: "VOIDED",
      amount: "25.50",
      reference: typo.reference,
      voiding: { reason: "WRONG_AMOUNT", previousStatus: "UNMATCHED" },
    });
    await approve({
      ...v,
      movementId: wrong,
      movementVersion: 2,
      idempotencyKey: randomUUID(),
    }).expect(409);
    const fixed = { ...v, movementVersion: 2, idempotencyKey: randomUUID() };
    expect((await approve(fixed).expect(200)).body.data.classification).toBe(
      "MATCHED",
    );
    await voidIt(v.movementId, 3).expect(409);
    expect(
      await store.rows(
        "SELECT resolution FROM payment_reconciliation_cases WHERE movement_id=$1 AND status<>'RESOLVED'",
        wrong,
      ),
    ).toEqual([]);
    // A delayed replay of the voided request does not bring it back.
    await post("payment-movements", typo).expect(409);
    // The same bank identifier can now record the corrected entry.
    const again = await post("payment-movements", {
      ...typo,
      amount: "26.00",
    }).expect(200);
    expect(again.body.data.id).not.toBe(wrong);
    for (const sql of [
      "UPDATE payment_movements SET status='UNMATCHED' WHERE status='VOIDED' RETURNING id",
      "UPDATE payment_movements SET amount=1 WHERE status='UNMATCHED' RETURNING id",
      "DELETE FROM payment_movement_voids RETURNING movement_id",
      "UPDATE payment_approvals SET amount=1 RETURNING id",
      "DELETE FROM payment_decisions RETURNING id",
      "DELETE FROM audit_logs RETURNING id",
      "DELETE FROM security_events RETURNING id",
    ])
      await expect(store.rows(sql), sql).rejects.toThrow("Protected");
    vi.restoreAllMocks();
  }, 25000);
  it("MP18 lets exactly one of approval and voiding win", async () => {
    vi.spyOn(clock, "now").mockReturnValue(new Date(opensAt));
    const { v } = await financial("voidrace");
    const [a, b] = await Promise.all([approve(v), voidIt(v.movementId, 1)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(
      await store.one(
        "SELECT status,(SELECT count(*)::int FROM payment_approvals WHERE movement_id=$1) approvals FROM payment_movements WHERE id=$1",
        v.movementId,
      ),
    ).toEqual(
      a.status === 200
        ? { status: "CONSUMED", approvals: 1 }
        : { status: "VOIDED", approvals: 0 },
    );
    vi.restoreAllMocks();
  }, 25000);
  it("MP18 releases a case only when its reviewer is disabled", async () => {
    vi.spyOn(clock, "now").mockReturnValue(new Date(opensAt));
    const { v } = await financial("voidrelease");
    const item = (await store.one<{ id: string }>(
      "SELECT id FROM payment_reconciliation_cases WHERE movement_id=$1",
      v.movementId,
    ))!;
    const resolve = (version: number, action: string) =>
      post("payment-cases/" + item.id + "/resolve", { version, action });
    await resolve(1, "CLAIM").expect(200);
    await resolve(2, "RELEASE").expect(409);
    const gone = await create("accounts", {
      email: "leaver@example.test",
      password: randomUUID(),
    });
    await api()
      .patch(base + "/accounts/" + gone + "/status")
      .set(headers())
      .send({ status: "disabled" })
      .expect(200);
    await store.rows(
      "UPDATE payment_reconciliation_cases SET assignee=$2 WHERE id=$1 RETURNING id",
      item.id,
      gone,
    );
    expect((await resolve(2, "RELEASE").expect(200)).body.data.status).toBe(
      "OPEN",
    );
    await resolve(3, "CLAIM").expect(200);
    await resolve(4, "ESCALATED_FOR_REFUND").expect(200);
    // Money owed back can no longer be dismissed as a typing mistake.
    await voidIt(v.movementId, 1).expect(409);
    vi.restoreAllMocks();
  }, 25000);
  it("MP18 delivers confirmations through the email adapter once", async () => {
    vi.spyOn(clock, "now").mockReturnValue(new Date(opensAt));
    const { v } = await financial("mailed");
    await approve(v).expect(200);
    const keys: string[] = [];
    const request = (async (_url: string, init: RequestInit) => {
      keys.push((init.headers as Record<string, string>)["Idempotency-Key"]!);
      return Response.json({ id: randomUUID() });
    }) as unknown as typeof fetch;
    const { email } = providersFrom(
      {
        ...config,
        EMAIL_ENABLED: true,
        RESEND_API_KEY: "re_synthetic",
        EMAIL_FROM: "avisos@example.test",
        PUBLIC_SITE_ORIGIN: "https://example.test",
      },
      undefined,
      request,
    );
    await consumeEvents(store, 50);
    while (await dispatch(store, email, 50));
    expect(
      await store.rows(
        "SELECT n.status,a.outcome,a.external_id IS NOT NULL ref FROM notification_deliveries n JOIN notification_attempts a ON a.delivery_id=n.id WHERE n.purchase_id=$1",
        v.purchaseId,
      ),
    ).toEqual(Array(2).fill({ status: "SENT", outcome: "SENT", ref: true }));
    expect(new Set(keys).size).toBe(keys.length);
    // After an outage used up the automatic attempts, a person can requeue.
    const stuck = (await store.one<{ id: string }>(
      "UPDATE notification_deliveries SET status='TEMPORARY',sent_at=NULL,attempts=3,next_attempt_at=NULL WHERE id=(SELECT id FROM notification_deliveries WHERE purchase_id=$1 ORDER BY id LIMIT 1) RETURNING id,version",
      v.purchaseId,
    ))!;
    await store.rows(
      "UPDATE notification_attempts SET ordinal=3 WHERE delivery_id=$1 RETURNING id",
      stuck.id,
    );
    const { version } = (await store.one<{ version: number }>(
      "SELECT version FROM notification_deliveries WHERE id=$1",
      stuck.id,
    ))!;
    const reader = await new Tokens(Buffer.from(config.JWT_SECRET, "hex")).read(
      owner.replace("Bearer ", ""),
    );
    await retry(store, reader, stuck.id, version, randomUUID());
    await dispatch(store, email, 50);
    expect(
      await store.one(
        "SELECT status,attempts FROM notification_deliveries WHERE id=$1",
        stuck.id,
      ),
    ).toEqual({ status: "SENT", attempts: 4 });
    const sent = keys.length;
    await dispatch(store, email, 50);
    expect(keys).toHaveLength(sent);
    vi.restoreAllMocks();
  }, 25000);
  it("MP18 spends no SMS quota on a refused destination and keeps the message id", async () => {
    let sends = 0;
    const engine = new Verification(
      store,
      { ...config, SMS_DAILY_LIMIT: 1000 },
      {
        SMS_OTP: {
          kind: "test",
          mode: "local",
          accepts: (to) => to.startsWith("+51"),
          send: async () => {
            sends++;
            return { delivery: "accepted", reference: "SM-synthetic" };
          },
        },
      },
    );
    const context = (destination: string) => ({
      subject: "customer:" + randomUUID(),
      purpose: "PHONE_VERIFICATION" as const,
      channel: "SMS_OTP" as const,
      destination,
      ip: "192.0.2.77",
    });
    const foreign = context("+12025550199");
    expect(await engine.request(foreign)).toBe(false);
    expect(
      await store.rows(
        "SELECT id FROM verification_challenges WHERE subject=$1",
        foreign.subject,
      ),
    ).toEqual([]);
    const local = context("+51987654321");
    expect(await engine.request(local)).toBe(true);
    expect(
      await store.one(
        "SELECT message_id FROM verification_challenges WHERE subject=$1",
        local.subject,
      ),
    ).toEqual({ message_id: "SM-synthetic" });
    expect(sends).toBe(1);
  });
});
