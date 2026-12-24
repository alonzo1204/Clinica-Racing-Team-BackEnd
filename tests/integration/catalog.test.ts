import { up as hardening } from "../../src/database/migrations/202612240005-auth-hardening.js";
import { up as motosUp } from "../../src/database/migrations/202612230005-motorcycles.js";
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
import {
  up,
  down,
} from "../../src/database/migrations/202612230004-product-catalog.js";
import { Store } from "../../src/modules/identity/store.js";
import { bootstrap } from "../../src/modules/identity/accounts.js";
import { createApp } from "../../src/app.js";
import { LocalStorage } from "../../src/modules/media/storage.js";
import { AuditService } from "../../src/modules/audit/audit.service.js";
describe.skipIf(!existsSync(".env.test"))("MP05 catalog", () => {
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
    const schema = "mp05_" + randomUUID().replaceAll("-", "");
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
    const form = { email: "owner@example.test", password: randomUUID() };
    await bootstrap(store, form);
    await up({ context });
    await down({ context });
    await up({ context });
    await motosUp({ context });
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
    cats = "products/categories",
    attrs = "products/attributes";
  const create = async (path: string, data: object): Promise<string> =>
    (await post(path, data).expect(201)).body.data.id;
  const brand = (name: string, classification = "PRODUCT") =>
    create(brands, { name, classification });
  const cat = (name: string, parentId?: string) =>
    create(cats, { name, parentId });
  async function fixture(name: string) {
    const brandId = await brand(name),
      categoryId = await cat(name);
    return {
      brandId,
      categoryId,
      name,
      summary: "Resumen",
      description: "Detalle",
      sku: name,
      currency: "PEN",
      priceMode: "CONSULT",
      availability: "AVAILABLE",
    };
  }
  it("separates roles, normalizes brands and protects category depth", async () => {
    for (const path of [brands, cats, attrs, "products"]) {
      await api()
        .get(base + "/" + path)
        .expect(401);
      await api()
        .get(base + "/" + path)
        .set(headers(auditor))
        .expect(200);
      await post(path, {}, auditor).expect(403);
    }
    await post(
      brands,
      { name: "Prúeba Uno", classification: "BOTH" },
      operator,
    ).expect(201);
    await post(brands, {
      name: " PRUEBA    uno ",
      classification: "PRODUCT",
      slug: "other",
    }).expect(409);
    const a = await cat("root"),
      b = await cat("child", a),
      c = await cat("leaf", b),
      d = await cat("four", c);
    for (const parentId of [a, b])
      await update(cats + "/" + a, { version: 1, parentId }).expect(400);
    await post(cats, { name: "deep", parentId: d }).expect(400);
    await read(brands).expect(200);
    await read(cats).expect(200);
  });
  it("checks SKU, trade codes, maker scope and explicit fitment", async () => {
    const p = await fixture("codes"),
      manufacturerId = await brand("maker", "MOTORCYCLE");
    const fit = { manufacturerId, yearFrom: 2020, yearTo: 2025, model: "Test" };
    const oem = { manufacturerId, type: "OEM_PART_NUMBER", code: "TEST-1" };
    for (const changes of [
      { identifiers: [{ type: "UPC", code: "036000291453" }] },
      { identifiers: [{ type: "MPN", code: "AA" }] },
      { compatibilities: [fit] },
      { fitment: "SPECIFIC", compatibilities: [{ ...fit, yearTo: 2019 }] },
      {
        fitment: "SPECIFIC",
        compatibilities: [fit, { ...fit, model: " TEST " }],
      },
      {
        fitment: "SPECIFIC",
        compatibilities: [{ ...fit, manufacturerId: p.brandId }],
      },
    ])
      await post("products", { ...p, ...changes }).expect(400);
    const id = await create("products", {
      ...p,
      fitment: "SPECIFIC",
      compatibilities: [fit],
      identifiers: [
        oem,
        { ...oem, code: "TEST-2" },
        { type: "UPC", code: "036000291452" },
      ],
    });
    const second = { ...p, slug: "second" };
    await post("products", { ...second, sku: "CODES" }).expect(409);
    for (const identifier of [
      { type: "EAN", code: "0036000291452" },
      { ...oem, code: "test 1" },
    ])
      await post("products", {
        ...second,
        sku: "other",
        identifiers: [identifier],
      }).expect(409);
    await create("products", {
      ...second,
      sku: "other",
      identifiers: [{ ...oem, manufacturerId: p.brandId }],
    });
    await archive(brands + "/" + manufacturerId, 1).expect(409);
    await update("products/" + id, { version: 1, featured: true }).expect(200);
  });
  it("enforces category attributes and immutable assigned types", async () => {
    const p = await fixture("typed");
    const def = await create(attrs, {
      name: "Size",
      categoryId: p.categoryId,
      key: "size",
      type: "NUMBER",
      required: true,
      filterable: true,
    });
    await create(attrs, {
      name: "Color",
      categoryId: p.categoryId,
      key: "color",
      type: "MULTI_SELECT",
      options: ["A", "B"],
    });
    for (const attributes of [
      {},
      { size: "1" },
      { size: 1, unknown: true },
      { size: 1, color: ["C"] },
    ])
      await post("products", { ...p, attributes }).expect(400);
    await create("products", { ...p, attributes: { size: 1, color: ["A"] } });
    await update(attrs + "/" + def, { version: 1, type: "TEXT" }).expect(409);
    await archive(attrs + "/" + def, 1).expect(409);
    const found = await api()
      .get(base + "/products")
      .set(headers())
      .query({ categoryId: p.categoryId, attribute: "size", value: "1" })
      .expect(200);
    expect(found.body.data.items).toHaveLength(1);
  });
  it("filters published products, protects media and suppresses a disabled branch", async () => {
    const p = await fixture("visible"),
      parent = await cat("ancestor");
    await update(cats + "/" + p.categoryId, {
      version: 1,
      parentId: parent,
    }).expect(200);
    const photo = (mediaId: string) => [
      { mediaId, slot: "primary", alt: "imagen" },
    ];
    for (const purpose of ["receipt", "branding"])
      await post("products", {
        ...p,
        images: photo(await upload(purpose)),
      }).expect(400);
    const img = await upload("product");
    const data = {
      ...p,
      priceMode: "FIXED",
      availability: "OUT_OF_STOCK",
      images: photo(img),
      featured: true,
    };
    for (const price of ["0.00", "1.222", 1.22, null])
      await post("products", { ...data, price }).expect(400);
    const price = "999999999999.99";
    const id = await create("products", { ...data, price }),
      path = "products/" + id;
    await api()
      .delete(base + "/media/" + img)
      .set(headers())
      .expect(409);
    await read("products/visible").expect(404);
    await post(path + "/publish", { version: 1 }).expect(200);
    const listing = () =>
      read("products").query({
        q: "vis",
        categoryId: p.categoryId,
        brandId: p.brandId,
        featured: true,
        availability: data.availability,
        minPrice: price,
        maxPrice: price,
        pageSize: 1,
        sort: "priceDesc",
      });
    expect((await listing().expect(200)).body.data.items).toMatchObject([
      {
        price,
        availability: data.availability,
        fitment: "UNSPECIFIED",
        whatsappUrl: null,
      },
    ]);
    expect((await listing().query({ page: 2 })).body.data.items).toEqual([]);
    await read("products?minPrice=invalid&maxPrice=1.00").expect(400);
    await read("products?pageSize=101").expect(400);
    await update("settings", {
      version: 0,
      whatsapp: "+12025550123",
      whatsappMessage: "Test & test",
    }).expect(200);
    const link = new URL(
      (await read("products/visible").expect(200)).body.data.whatsappUrl,
    );
    expect(link.searchParams.get("text")).toContain(
      "Test & test\nvisible\nSKU VISIBLE\nhttps://example.test/productos/visible",
    );
    await update(cats + "/" + parent, { version: 1, active: false }).expect(
      200,
    );
    await read("products/visible").expect(404);
    expect((await listing()).body.data.items).toEqual([]);
    await update(cats + "/" + parent, { version: 2, active: true }).expect(200);
    await read("products/visible").expect(200);
    await post(path + "/unpublish", { version: 2 }).expect(200);
    await read("products/visible").expect(404);
    await archive(path, 3).expect(200);
    await read("products/visible").expect(404);
  });
  it("serializes concurrent revisions, rolls back audit failures and guards downgrade", async () => {
    const id = await create("products", await fixture("race")),
      path = "products/" + id;
    const results = await Promise.all(
      [true, false].map((featured) => update(path, { version: 1, featured })),
    );
    expect(results.map((x) => x.status).sort()).toEqual([200, 409]);
    const spy = vi
      .spyOn(AuditService, "record")
      .mockRejectedValueOnce(Error("audit unavailable"));
    try {
      await update(path, { version: 2, availability: "OUT_OF_STOCK" }).expect(
        500,
      );
    } finally {
      spy.mockRestore();
    }
    expect(
      (
        await api()
          .get(base + "/" + path)
          .set(headers())
          .expect(200)
      ).body.data,
    ).toMatchObject({ version: 2, availability: "AVAILABLE" });
    expect(
      await store.rows(
        "SELECT id FROM audit_logs WHERE resource_id=$1 AND resource_type='product'",
        id,
      ),
    ).toHaveLength(2);
    await expect(
      down({ context: store.db.getQueryInterface() }),
    ).rejects.toThrow(/history/);
  });
});
