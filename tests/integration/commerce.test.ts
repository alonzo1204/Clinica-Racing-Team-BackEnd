import { up as hardening } from "../../src/database/migrations/202612240005-auth-hardening.js";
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
import {
  up,
  down,
} from "../../src/database/migrations/202612230006-commerce.js";
import { Store } from "../../src/modules/identity/store.js";
import { bootstrap } from "../../src/modules/identity/accounts.js";
import { createApp } from "../../src/app.js";
import { LocalStorage } from "../../src/modules/media/storage.js";
import { AuditService } from "../../src/modules/audit/audit.service.js";
describe.skipIf(!existsSync(".env.test"))("MP07 commerce", () => {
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
    const schema = "mp07_" + randomUUID().replaceAll("-", "");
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
  const publish = (path: string, id: string, version = 1) =>
    post(path + "/" + id + "/publish", { version }).expect(200);
  const get = (path: string, token = owner) =>
    api()
      .get(base + "/" + path)
      .set(headers(token));
  const search = (q: string) => read("search").query({ q }).expect(200);
  const event = (data: object) =>
    api()
      .post(pub + "/analytics/events")
      .send(data);
  const promo = {
    name: "Campaña",
    startsAt: "2020-01-01T00:00:00Z",
    endsAt: "2099-01-01T00:00:00Z",
    discountType: "PERCENTAGE",
    value: "10.00",
  };
  const image = (mediaId: string, slot = "primary") => ({
    mediaId,
    slot,
    alt: "Foto",
  });
  async function product(key: string, price: string | null = "10.05") {
    const brandId = await create("products/brands", {
      name: "Marca " + key,
      classification: "BOTH",
    });
    const categoryId = await create("products/categories", {
      name: "Categoria " + key,
    });
    const mediaId = await upload("product");
    const data = {
      brandId,
      categoryId,
      price,
      priceMode: price ? "FIXED" : "CONSULT",
      currency: "PEN",
      availability: "AVAILABLE",
      sku: key,
      name: key,
      summary: "Pieza",
      description: "Ejemplo",
      images: [image(mediaId)],
    };
    const productId = await create("products", data);
    await publish("products", productId);
    return { data, mediaId, brandId, categoryId, productId };
  }
  it("protects roles, lifecycle and transactional audit", async () => {
    for (const path of [
      "promotions",
      "analytics",
      "analytics/search-demand",
      "featured",
    ]) {
      await get(path, auditor).expect(200);
      await get(path, operator).expect(403);
    }
    for (const path of ["promotions", "featured", "search/synonyms"])
      await post(path, {}, auditor).expect(403);
    const id = await create("search/synonyms", {
      term: "muestra",
      replacement: "ejemplo",
    });
    const spy = vi
      .spyOn(AuditService, "record")
      .mockRejectedValueOnce(Error("audit unavailable"));
    try {
      await update("search/synonyms/" + id, {
        version: 1,
        term: "otro",
      }).expect(500);
    } finally {
      spy.mockRestore();
    }
    await publish("search/synonyms", id);
    await archive("search/synonyms/" + id, 2).expect(200);
    expect(
      await store.rows("SELECT id FROM audit_logs WHERE resource_id=$1", id),
    ).toHaveLength(3);
    await expect(
      down({ context: store.db.getQueryInterface() }),
    ).rejects.toThrow(/history/);
  });
  it("ranks identifiers, synonyms, FTS and typos without leaking drafts, and flags duplicates", async () => {
    const { data, mediaId, brandId, productId } = await product("ZXCODE");
    const identifiers = [
      { type: "OEM_PART_NUMBER", manufacturerId: brandId, code: "ABC-123" },
    ];
    await update("products/" + productId, {
      version: 2,
      name: "Batería",
      identifiers,
    }).expect(200);
    await create("products", { ...data, sku: "hidden", name: "Ocultox" });
    const term = await create("search/synonyms", {
      term: "acumulador",
      replacement: "bateria",
    });
    await publish("search/synonyms", term);
    for (const q of [
      "zxcode",
      "abc123",
      "bateria",
      "baterria",
      "acumulador",
      "bateria pieza",
    ])
      expect((await search(q)).body.data.items[0].id).toBe(productId);
    expect((await search("Ocultox")).body.data.items).toEqual([]);
    expect(
      (await read("search/suggestions?q=marca").expect(200)).body.data.items
        .length,
    ).toBeGreaterThan(0);
    for (const body of [
      { sku: data.sku },
      { identifiers },
      { mediaIds: [mediaId] },
      { brandId, name: "bateria" },
    ]) {
      const items = (
        await post("products/duplicate-candidates", body).expect(200)
      ).body.data.items;
      expect(items).toContainEqual(
        expect.objectContaining({
          id: productId,
          confidence:
            "sku" in body || "identifiers" in body ? "CONFIRMED" : "PROBABLE",
        }),
      );
    }
  });
  it("resolves exact discounts and synchronizes effective filters, dates, banners and search", async () => {
    const { productId, categoryId, brandId, data } = await product("Oferta");
    const bannerId = await create("banners", {
      placement: "HOME_HERO",
      content: { title: "Promo" },
      images: [
        image(await upload("banner"), "desktop"),
        image(await upload("banner"), "mobile"),
      ],
    });
    await publish("banners", bannerId);
    const path = "products/oferta";
    const price = async (value: string) =>
      expect((await read(path).expect(200)).body.data).toMatchObject({
        price: "10.05",
        effectivePrice: value,
      });
    const campaign = async (body: object) => {
      const id = await create("promotions", { ...promo, ...body });
      await publish("promotions", id);
      return id;
    };
    const fixed = {
      discountType: "FIXED_AMOUNT",
      value: "2.00",
      currency: "PEN",
    };
    for (const bad of [
      { value: "100.00" },
      { ...fixed, value: "10.05" },
      { ...fixed, currency: "USD" },
      { categoryId },
    ])
      await post("promotions", { ...promo, productId, ...bad }).expect(400);
    const first = await campaign({
      productId,
      bannerId,
      startsAt: "2098-01-01T00:00:00Z",
    });
    await price("10.05");
    await event({
      eventId: randomUUID(),
      type: "BANNER_CLICK",
      entryId: bannerId,
    }).expect(404);
    expect((await read("home")).body.data.banners).toEqual([]);
    await update("promotions/" + first, {
      version: 2,
      startsAt: promo.startsAt,
    }).expect(200);
    await price("9.04");
    await event({
      eventId: randomUUID(),
      type: "BANNER_CLICK",
      entryId: bannerId,
    }).expect(200);
    expect((await read("home")).body.data.banners).toHaveLength(1);
    const second = await campaign({ ...fixed, categoryId });
    await price("8.05");
    const tie = await campaign({ ...fixed, productId });
    expect((await read(path)).body.data.promotion.id).toBe(
      [second, tie].sort()[0],
    );
    await archive("promotions/" + tie, 2).expect(200);
    await campaign({
      ...fixed,
      productBrandId: brandId,
      currency: "USD",
      priority: 100,
    });
    await price("8.05");
    await update("promotions/" + first, { version: 3, priority: 1 }).expect(
      200,
    );
    await price("9.04");
    expect((await search("Oferta")).body.data.items[0].effectivePrice).toBe(
      "9.04",
    );
    expect((await read("promotions").expect(200)).body.data.items[0].id).toBe(
      first,
    );
    const other = await create("products", {
      ...data,
      name: "Alternativa",
      sku: "alt",
      price: "9.50",
    });
    await publish("products", other);
    expect(
      (
        await read("products").query({
          brandId,
          sort: "priceAsc",
          maxPrice: "9.04",
        })
      ).body.data.items.map(
        (x: { effectivePrice: string }) => x.effectivePrice,
      ),
    ).toEqual(["7.50", "9.04"]);
    expect(
      (await read(path + "/related").expect(200)).body.data.items[0].id,
    ).toBe(other);
    await archive("promotions/" + second, 2).expect(200);
    await update("promotions/" + first, {
      version: 4,
      endsAt: "2021-01-01T00:00:00Z",
    }).expect(200);
    await price("10.05");
    expect((await read("home")).body.data.banners).toEqual([]);
  });
  it("handles consult prices, motorcycles, availability and manual rankings", async () => {
    const { productId, brandId, categoryId } = await product("Consultar", null);
    const p = await create("promotions", { ...promo, categoryId });
    await publish("promotions", p);
    expect((await read("products/consultar")).body.data).toMatchObject({
      effectivePrice: null,
      promotion: null,
    });
    const modelId = await create("motorcycles/models", {
      brandId,
      name: "Fulgor",
      segment: "SPORT",
      yearFrom: 2020,
      yearTo: 2025,
    });
    const listing = {
      modelId,
      code: "MOT",
      title: "Rayo",
      modelYear: 2022,
      condition: "NEW",
      availability: "AVAILABLE",
      details: { summary: "Resumen", description: "Detalle" },
      images: [image(await upload("motorcycle"))],
      priceMode: "FIXED",
      price: "200.00",
      currency: "PEN",
      featured: true,
    };
    const motorcycleId = await create("motorcycles", listing);
    await publish("motorcycles", motorcycleId);
    const promoId = await create("promotions", {
      ...promo,
      motorcycleBrandId: brandId,
    });
    await publish("promotions", promoId);
    expect(
      (await read("motorcycles?maxPrice=180.00&sort=priceAsc")).body.data
        .items[0].effectivePrice,
    ).toBe("180.00");
    expect((await read("motorcycles/rayo/related")).body.data.items).toEqual(
      [],
    );
    expect(
      (await read("search/suggestions?q=fulgor")).body.data.items[0].id,
    ).toBe(modelId);
    const policy = await create("featured", { mode: "MANUAL" });
    await publish("featured", policy);
    expect((await read("home")).body.data.featured).toMatchObject([
      { id: motorcycleId, effectivePrice: "180.00" },
    ]);
    await update("motorcycles/" + motorcycleId, {
      version: 2,
      availability: "SOLD",
    }).expect(200);
    await update("products/" + productId, {
      version: 2,
      availability: "OUT_OF_STOCK",
      featured: true,
    }).expect(200);
    expect((await read("home")).body.data.featured).toEqual([]);
    await update("featured/" + policy, {
      version: 2,
      mode: "AUTOMATIC",
    }).expect(200);
    expect((await read("home")).body.data.featured).not.toContainEqual(
      expect.objectContaining({ id: motorcycleId }),
    );
    await post("motorcycles/" + motorcycleId + "/unpublish", {
      version: 3,
    }).expect(200);
    expect((await search("Rayo")).body.data.items).toEqual([]);
    await event({
      eventId: randomUUID(),
      type: "MOTORCYCLE_VIEW",
      motorcycleId,
    }).expect(404);
  });
  it("aggregates once, rejects private payloads and retains only allowlisted demand", async () => {
    const { productId } = await product("Conteo");
    const hit = { eventId: randomUUID(), type: "PRODUCT_VIEW", productId };
    const pair = await Promise.all([
      event(hit).expect(200),
      event(hit).expect(200),
    ]);
    expect(pair.map((r) => r.body.data.recorded).sort()).toEqual([false, true]);
    await event({ ...hit, extra: "a".repeat(1200) }).expect(413);
    await event({ ...hit, url: "example.test" }).expect(400);
    await event({ ...hit, productId: randomUUID() }).expect(404);
    await event({ ...hit, type: "SEARCH" }).expect(400);
    await event({ eventId: randomUUID(), type: "SEARCH" }).expect(200);
    const serviceId = await create("services", {
      content: {
        name: "Limpieza",
        description: "Detalle",
        summary: "Servicio",
        priceMode: "FROM",
        price: "15.00",
      },
      images: [image(await upload("service"))],
    });
    await publish("services", serviceId);
    await event({
      eventId: randomUUID(),
      type: "SERVICE_VIEW",
      entryId: serviceId,
    }).expect(200);
    expect((await search("limpieza")).body.data.items[0].id).toBe(serviceId);
    await update("settings", { version: 0, whatsapp: "+12025550123" }).expect(
      200,
    );
    await event({
      eventId: randomUUID(),
      type: "WHATSAPP_CLICK",
      productId,
    }).expect(200);
    const report = (await get("analytics?days=7").expect(200)).body.data;
    expect(report.top).toContainEqual(
      expect.objectContaining({ id: productId, current: "1", previous: "0" }),
    );
    expect(report.totals).toContainEqual(
      expect.objectContaining({ type: "WHATSAPP_CLICK", current: "1" }),
    );
    for (const q of [
      "test@example.test",
      "12345678",
      "https://example.test",
      "secreto",
      "alforjas",
      "ALFORJAS",
    ])
      await search(q);
    const demand = (await get("analytics/search-demand").expect(200)).body.data
      .items;
    expect(demand).toMatchObject([{ term: "alforjas", current: "2" }]);
    await get("analytics?days=91").expect(400);
  });
});
