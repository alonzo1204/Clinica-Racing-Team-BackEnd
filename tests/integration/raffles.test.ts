import { up as hardening } from "../../src/database/migrations/202612240005-auth-hardening.js";
import { up as tickets } from "../../src/database/migrations/202612230009-tickets.js";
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
import { up as purchases } from "../../src/database/migrations/202612230008-purchases.js";
import { clock } from "../../src/modules/raffles/repository.js";
import { up as commerce } from "../../src/database/migrations/202612230006-commerce.js";
import {
  up,
  down,
} from "../../src/database/migrations/202612230007-raffles.js";
import { Store } from "../../src/modules/identity/store.js";
import { bootstrap } from "../../src/modules/identity/accounts.js";
import { createApp } from "../../src/app.js";
import { LocalStorage } from "../../src/modules/media/storage.js";
import { AuditService } from "../../src/modules/audit/audit.service.js";
describe.skipIf(!existsSync(".env.test"))("MP08 raffles", () => {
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
  const api = () =>
    request(
      createApp(config, async () => undefined, undefined, {
        db: store.db,
        storage: disk,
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
  const update = (path: string, body: object) =>
    api()
      .patch(base + "/" + path)
      .set(headers())
      .send(body);
  const read = (path: string) => api().get(pub + "/" + path);
  const archive = (path: string, version: number) =>
    api()
      .delete(base + "/" + path)
      .set(headers())
      .send({ version });
  beforeAll(async () => {
    config = { ...readConfig(), PUBLIC_SITE_ORIGIN: "https://example.test" };
    assertTestTarget(config);
    const db = connect(config);
    const schema = "mp08_" + randomUUID().replaceAll("-", "");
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
    await hardening({ context });
    await business({ context });
    await workshop({ context });
    await catalog({ context });
    await motorcycles({ context });
    await commerce({ context });
    const form = { email: "owner@example.test", password: randomUUID() };
    await bootstrap(store, form);
    await up({ context });
    await down({ context });
    await up({ context });
    await purchases({ context });
    await tickets({ context });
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
    capacity: 100,
    opensAt,
    closesAt,
    publishAt,
    drawAt,
    timeZone: "America/Lima",
    ticketMode: "INCREMENTAL_POOL",
    numberFrom: 1,
    numberTo: 100,
    blockSize: 25,
    refillThreshold: 5,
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
  it("separates permissions, validates commercial inputs and supports independent modes", async () => {
    time(publishAt);
    await api()
      .get(base + "/raffles")
      .expect(401);
    await get("raffles", auditor).expect(200);
    await get("raffles", operator).expect(403);
    for (const role of [operator, auditor])
      await post("raffles", data("restricted"), role).expect(403);
    const legacy = {
      ...data("legacy"),
      ticketMode: "LEGACY",
      blockSize: null,
      refillThreshold: null,
      winnerMode: "EXTERNAL_RESULT",
      unitPrice: "999999999999.99",
    };
    const ids = await Promise.all([
      create("raffles", legacy),
      create("raffles", data("pool")),
    ]);
    expect(new Set(ids).size).toBe(2);
    expect((await get("raffles/" + ids[0])).body.data.unitPrice).toBe(
      legacy.unitPrice,
    );
    await post("raffles", { ...data("POOL"), slug: "alt" }).expect(409);
    await post("raffles", { ...data("other"), slug: "pool" }).expect(409);
    for (const bad of [
      { capacity: 0 },
      { capacity: 1.2 },
      { unitPrice: 1.25 },
      { unitPrice: "0.00" },
      { numberTo: 99 },
      { blockSize: 101 },
      { refillThreshold: 25 },
      { ticketMode: "LEGACY" },
      { timeZone: "not/real" },
      { closesAt: opensAt },
      { publishAt: drawAt },
      { drawAt: opensAt },
      { winnerMode: "AUTO" },
      { state: "OPEN" },
    ])
      await post("raffles", { ...data("invalid"), ...bad }).expect(400);
    const path = "raffles/" + ids[1];
    for (const op of ["open", "publish", "schedule", "resume", "close"])
      await post(path + "/" + op, { version: 1 }).expect(409);
    await update(path, { version: 1, state: "COMPLETED" }).expect(400);
    await update(path, { version: 1, eventVersion: 1, ...prize }).expect(400);
    await post(path + "/cancel", { version: 1 }).expect(200);
    await post(path + "/open", { version: 2 }).expect(409);
    await archive(path, 2).expect(200);
    await read("raffles/pool").expect(404);
  });
  it("protects media and published terms, orders prizes and never leaks actors", async () => {
    time(publishAt);
    for (const purpose of ["receipt", "product", "prize"])
      await post("raffles", {
        ...data("wrong"),
        images: [image(await upload(purpose))],
      }).expect(400);
    const cover = await upload("raffle"),
      photo = await upload("prize");
    const id = await create("raffles", {
        ...data("history"),
        images: [image(cover)],
      }),
      path = "raffles/" + id;
    await post(path + "/prizes", {
      ...prize,
      eventVersion: 1,
      images: [image(cover)],
    }).expect(400);
    const first = await create(path + "/prizes", {
      ...prize,
      eventVersion: 1,
      images: [image(photo)],
    });
    await update(path + "/prizes/" + first, {
      version: 1,
      eventVersion: 2,
      name: "Primero",
    }).expect(200);
    await create(path + "/prizes", {
      ...prize,
      eventVersion: 3,
      position: 2,
      referenceValue: "25.15",
      currency: "PEN",
    });
    await post(path + "/publish", { version: 4 }).expect(409);
    for (const mediaId of [cover, photo])
      await api()
        .delete(base + "/media/" + mediaId)
        .set(headers())
        .expect(409);
    await post(path + "/terms", {
      eventVersion: 4,
      ...terms,
      title: "<script>",
    }).expect(400);
    const old = await create(path + "/terms", { eventVersion: 4, ...terms });
    await post(path + "/terms/" + old + "/publish", { eventVersion: 5 }).expect(
      200,
    );
    for (const statement of [
      "UPDATE raffle_terms_versions SET title='X' WHERE id=$1",
      "DELETE FROM raffle_terms_versions WHERE id=$1",
    ])
      await expect(
        store.rows(statement + " RETURNING id", old),
      ).rejects.toThrow(/Immutable/);
    const next = await create(path + "/terms", {
      eventVersion: 6,
      ...terms,
      title: "Segunda",
    });
    await post(path + "/terms/" + next + "/publish", {
      eventVersion: 7,
    }).expect(200);
    await post(path + "/publish", { version: 8 }).expect(200);
    await read("raffles/history").expect(404);
    await update(path, { version: 9, capacity: 50 }).expect(409);
    await expect(
      store.rows(
        "UPDATE raffle_events SET capacity=50 WHERE id=$1 RETURNING id",
        id,
      ),
    ).rejects.toThrow(/Frozen/);
    await expect(
      store.rows(
        "UPDATE raffle_prizes SET position=5 WHERE id=$1 RETURNING id",
        first,
      ),
    ).rejects.toThrow(/Frozen/);
    await expect(
      store.rows(
        "DELETE FROM raffle_prize_images WHERE owner_id=$1 RETURNING owner_id",
        first,
      ),
    ).rejects.toThrow(/Frozen/);
    await post(path + "/schedule", { version: 9 }).expect(200);
    const current = (await read("raffles/history/terms").expect(200)).body.data;
    expect(current).toMatchObject({ id: next, version: 2 });
    expect(current.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(current.createdBy).toBeUndefined();
    expect(
      (await read("raffles/history/prizes")).body.data.items,
    ).toMatchObject([
      { name: "Primero" },
      { position: 2, referenceValue: "25.15" },
    ]);
    expect((await get(path + "/terms/" + old)).body.data.title).toBe(
      terms.title,
    );
    await api()
      .delete(base + "/" + path + "/prizes/" + first)
      .set(headers())
      .send({ version: 2, eventVersion: 10 })
      .expect(409);
  });
  it("enforces inclusive opening, exclusive close, retries and critical locks", async () => {
    time(publishAt);
    const { path } = await prepare("window");
    const status = async () =>
      (await read("raffles/window/status").expect(200)).body.data;
    time("2029-12-31T23:59:59.999Z");
    for (const suffix of ["", "/prizes", "/terms", "/status"])
      await read("raffles/window" + suffix).expect(404);
    time("2030-01-01T23:59:59.999Z");
    await post(path + "/open", { version: 6 }).expect(409);
    time(opensAt);
    expect((await status()).eligible).toBe(false);
    const pair = await Promise.all([
      post(path + "/open", { version: 6 }),
      post(path + "/open", { version: 6 }),
    ]);
    expect(pair.map((r) => r.body.data.version)).toEqual([7, 7]);
    expect(await status()).toMatchObject({
      eligible: true,
      effectiveState: "OPEN",
      serverTime: opensAt,
    });
    expect(
      (await read("raffles?state=OPEN&featured=true")).body.data.items,
    ).toHaveLength(1);
    await update(path, { version: 7, unitPrice: "11.00" }).expect(409);
    await post(path + "/terms", { ...terms, eventVersion: 7 }).expect(409);
    await post(path + "/pause", { version: 7 }).expect(200);
    expect((await status()).eligible).toBe(false);
    await post(path + "/resume", { version: 8 }).expect(200);
    await update(path, { version: 9, name: "Editorial" }).expect(200);
    time("2030-01-02T23:59:59.999Z");
    expect((await status()).eligible).toBe(true);
    time(closesAt);
    expect(await status()).toMatchObject({
      state: "OPEN",
      effectiveState: "SALES_CLOSED",
      eligible: false,
      closesAt,
    });
    await post(path + "/pause", { version: 10 }).expect(409);
    for (let i = 0; i < 2; i++)
      await post(path + "/close", { version: 10 }).expect(200);
    await post(path + "/open", { version: 11 }).expect(409);
    await post(path + "/unpublish", { version: 11 }).expect(200);
    await read("raffles/window").expect(404);
    await archive(path, 12).expect(200);
  });
  it("serializes competing commands and rolls back mutation with audit", async () => {
    time(opensAt);
    const { path, id } = await prepare("race");
    const spy = vi
      .spyOn(AuditService, "record")
      .mockRejectedValueOnce(Error("synthetic failure"));
    try {
      await post(path + "/open", { version: 6 }).expect(500);
    } finally {
      spy.mockRestore();
    }
    expect((await get(path)).body.data).toMatchObject({
      state: "SCHEDULED",
      version: 6,
    });
    const results = await Promise.all(
      ["open", "cancel"].map((op) => post(path + "/" + op, { version: 6 })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(
      await store.rows(
        "SELECT id FROM audit_logs WHERE resource_id=$1 AND action IN ('raffle_lifecycle.open','raffle_lifecycle.cancel')",
        id,
      ),
    ).toHaveLength(1);
    await expect(
      down({ context: store.db.getQueryInterface() }),
    ).rejects.toThrow(/history/);
    vi.restoreAllMocks();
  });
});
