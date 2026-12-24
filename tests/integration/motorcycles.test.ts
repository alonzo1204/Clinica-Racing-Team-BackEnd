import { up as hardening } from "../../src/database/migrations/202612240005-auth-hardening.js";
import { up as commerceUp } from "../../src/database/migrations/202612230006-commerce.js";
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
import {
  up,
  down,
} from "../../src/database/migrations/202612230005-motorcycles.js";
import { Store } from "../../src/modules/identity/store.js";
import { bootstrap } from "../../src/modules/identity/accounts.js";
import { createApp } from "../../src/app.js";
import { LocalStorage } from "../../src/modules/media/storage.js";
import { AuditService } from "../../src/modules/audit/audit.service.js";
describe.skipIf(!existsSync(".env.test"))("MP06 motorcycles", () => {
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
    const schema = "mp06_" + randomUUID().replaceAll("-", "");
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
    const form = { email: "owner@example.test", password: randomUUID() };
    await bootstrap(store, form);
    await up({ context });
    await down({ context });
    await up({ context });
    await commerceUp({ context });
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
  const brands = "products/brands",
    models = "motorcycles/models",
    units = "motorcycles";
  const create = async (path: string, data: object): Promise<string> =>
    (await post(path, data).expect(201)).body.data.id;
  const brand = (name: string, classification = "MOTORCYCLE") =>
    create(brands, { name, classification });
  const spec = (brandId: string, name: string) => ({
    brandId,
    name,
    segment: "SPORT",
    yearFrom: 2000,
    yearTo: 2025,
    specifications: { abs: false, displacementCc: 125 },
  });
  const unit = (modelId: string, code: string) => ({
    modelId,
    title: code,
    code,
    condition: "NEW",
    availability: "AVAILABLE",
    modelYear: 2020,
    priceMode: "CONSULT",
    currency: "PEN",
    details: { summary: "Resumen", description: "Descripción" },
  });
  const get = (path: string) =>
    api()
      .get(base + "/" + path)
      .set(headers());
  const images = (mediaId: string) => [
    { slot: "primary", alt: "Unidad", mediaId },
  ];
  it("limits write and read roles, validates references, overlaps and specification types", async () => {
    for (const path of [models, units]) {
      await api()
        .get(base + "/" + path)
        .expect(401);
      await api()
        .get(base + "/" + path)
        .set(headers(operator))
        .expect(403);
      await api()
        .get(base + "/" + path)
        .set(headers(auditor))
        .expect(200);
      for (const role of [operator, auditor])
        await post(path, {}, role).expect(403);
    }
    const retired = await brand("retired");
    await archive(brands + "/" + retired, 1).expect(200);
    for (const id of [retired, await brand("product", "PRODUCT")])
      await post(models, spec(id, "invalid")).expect(400);
    const b = await brand("maker", "BOTH"),
      m = spec(b, "Modelo Demo");
    for (const specifications of [
      { abs: 0 },
      { cylinders: -1 },
      { extra: Array(25).fill({ name: "test", value: true }) },
      { vin: "x" },
    ])
      await post(models, { ...m, specifications }).expect(400);
    await create(models, m);
    await post(models, {
      ...m,
      name: " MÓDELO    demo",
      slug: "another",
      yearFrom: 2024,
      yearTo: 2026,
    }).expect(409);
    await update(brands + "/" + b, {
      version: 1,
      classification: "PRODUCT",
    }).expect(409);
    await archive(brands + "/" + b, 1).expect(409);
  });
  it("copies versioned specifications for independent offers and rejects sensitive fields", async () => {
    const id = await create(models, spec(await brand("Factory"), "Demo"));
    const p = unit(id, "alpha");
    for (const field of ["code", "slug"])
      await post(units, { ...p, [field]: "ABC12345678901234" }).expect(400);
    await post(units, { ...p, modelYear: 1999 }).expect(400);
    await post(units, { ...p, details: { ...p.details, vin: "test" } }).expect(
      400,
    );
    await post(units, { ...p, priceMode: "FIXED", price: 1.23 }).expect(400);
    const a = await create(units, p);
    await update(models + "/" + id, {
      version: 1,
      specifications: { batteryKwh: 8, rangeKm: 0 },
    }).expect(200);
    await post(units, { ...unit(id, "beta"), modelVersion: 1 }).expect(409);
    const second = await create(units, {
      ...unit(id, "beta"),
      condition: "USED",
      mileage: 100,
      details: { ...p.details, maintenanceHistory: "Declarado" },
    });
    expect((await get(units + "/" + a)).body.data).toMatchObject({
      modelVersion: 1,
      specifications: { abs: false, displacementCc: 125 },
      mileage: null,
    });
    expect((await get(units + "/" + second)).body.data.specifications).toEqual({
      batteryKwh: 8,
      rangeKm: 0,
    });
    await post(units, { ...p, slug: "another" }).expect(409);
  });
  it("uses identical visibility for filters and details and removes purchase CTA when sold", async () => {
    const brandId = await brand("Synthetic"),
      modelId = await create(models, spec(brandId, "Road")),
      p = unit(modelId, "gamma");
    for (const purpose of ["receipt", "product"])
      await post(units, { ...p, images: images(await upload(purpose)) }).expect(
        400,
      );
    const media = await upload("motorcycle"),
      price = "999999999999.99";
    const id = await create(units, {
        ...p,
        featured: true,
        images: images(media),
        priceMode: "FIXED",
        price,
        mileage: 0,
      }),
      path = units + "/" + id;
    await api()
      .delete(base + "/media/" + media)
      .set(headers())
      .expect(409);
    const hidden = async () => {
      await read(units + "/gamma").expect(404);
      for (const path of [
        units,
        models,
        units + "/brands",
        units + "/segments",
      ])
        expect((await read(path).expect(200)).body.data.items).toEqual([]);
    };
    await hidden();
    await update("settings", {
      version: 0,
      whatsapp: "+12025550123",
      whatsappMessage: "Test & test",
    }).expect(200);
    await post(path + "/publish", { version: 1 }).expect(200);
    const filters = {
      q: "synthetic",
      condition: "NEW",
      availability: "AVAILABLE",
      segment: "SPORT",
      brandId,
      modelId,
      minCc: 125,
      maxCc: 125,
      minYear: 2020,
      maxYear: 2020,
      minMileage: 0,
      maxMileage: 0,
      featured: true,
      minPrice: price,
      maxPrice: price,
      sort: "priceDesc",
      pageSize: 1,
    };
    const query = (page: number) => read(units).query({ ...filters, page });
    const item = (await query(1).expect(200)).body.data.items[0];
    expect(item.price).toBe(price);
    expect(item.version).toBeUndefined();
    expect(new URL(item.whatsappUrl).searchParams.get("text")).toContain(
      "Synthetic\nRoad\n2020\nNueva\nGAMMA\nhttps://example.test/motocicletas/gamma",
    );
    expect((await query(2)).body.data.items).toEqual([]);
    await read(units + "?pageSize=101").expect(400);
    await read(units + "?minCc=500&maxCc=200").expect(400);
    for (const route of [models, units + "/brands", units + "/segments"])
      expect((await read(route)).body.data.items).toHaveLength(1);
    for (const [index, availability] of ["SOLD", "UNAVAILABLE"].entries()) {
      await update(path, { version: index + 2, availability }).expect(200);
      expect(
        (await read(units + "/gamma").expect(200)).body.data,
      ).toMatchObject({ price, availability, whatsappUrl: null });
      expect((await query(1)).body.data.items).toEqual([]);
    }
    await update(models + "/" + modelId, { version: 1, active: false }).expect(
      200,
    );
    await hidden();
    await update(models + "/" + modelId, { version: 2, active: true }).expect(
      200,
    );
    await post(path + "/unpublish", { version: 4 }).expect(200);
    await hidden();
    await archive(path, 5).expect(200);
    await archive(models + "/" + modelId, 3).expect(200);
    await hidden();
  });
  it("rejects stale writes, rolls back audit failures and protects history", async () => {
    const modelId = await create(
        models,
        spec(await brand("Concurrency"), "Race"),
      ),
      id = await create(units, unit(modelId, "delta")),
      path = units + "/" + id;
    const results = await Promise.all(
      ["1.00", "2.00"].map((price) =>
        update(path, { version: 1, priceMode: "FIXED", price }),
      ),
    );
    expect(results.map((x) => x.status).sort()).toEqual([200, 409]);
    const spy = vi
      .spyOn(AuditService, "record")
      .mockRejectedValueOnce(Error("audit unavailable"));
    try {
      await update(path, { version: 2, availability: "SOLD" }).expect(500);
    } finally {
      spy.mockRestore();
    }
    expect((await get(path)).body.data).toMatchObject({
      version: 2,
      availability: "AVAILABLE",
    });
    expect(
      await store.rows(
        "SELECT id FROM audit_logs WHERE resource_id=$1 AND resource_type='motorcycle_listing'",
        id,
      ),
    ).toHaveLength(2);
    await expect(
      down({ context: store.db.getQueryInterface() }),
    ).rejects.toThrow(/history/);
  });
});
