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
import { bootstrap } from "../../src/modules/identity/accounts.js";
import { createApp } from "../../src/app.js";
import { LocalStorage } from "../../src/modules/media/storage.js";
import { AuditService } from "../../src/modules/audit/audit.service.js";
describe.skipIf(!existsSync(".env.test"))("MP09 purchases", () => {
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
    await bootstrap(store, form);
    await up({ context });
    await down({ context });
    await up({ context });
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
  const prepare = async (code: string) => {
    const id = await create("raffles", {
      ...data(code),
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
  const setup = async (code: string, configure = true) => {
    time(opensAt);
    const e = await prepare(code);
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
});
