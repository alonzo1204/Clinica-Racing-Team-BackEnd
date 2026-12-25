import { up as hardening } from "../../src/database/migrations/202612240005-auth-hardening.js";
import { up as productsUp } from "../../src/database/migrations/202612230004-product-catalog.js";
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
import {
  up,
  down,
} from "../../src/database/migrations/202612230003-workshop-cms.js";
import { Store } from "../../src/modules/identity/store.js";
import { bootstrap } from "../../src/modules/identity/accounts.js";
import { createApp } from "../../src/app.js";
import { LocalStorage } from "../../src/modules/media/storage.js";
import { MediaService } from "../../src/modules/media/media.service.js";
import { AuditService } from "../../src/modules/audit/audit.service.js";
describe.skipIf(!existsSync(".env.test"))("MP04 workshop", () => {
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
  const service = {
    name: "Revisión Técnica",
    summary: "Resumen",
    description: "Detalles",
    priceMode: "FROM",
    price: "10.00",
  };
  const image = (mediaId: string, slot: string) => ({
    slot,
    mediaId,
    alt: "Imagen",
  });
  const serviceData = (id: string, slug: string) => ({
    slug,
    content: service,
    images: [image(id, "primary")],
  });
  const section = {
    key: "ABOUT_US",
    content: { title: "Título", description: "Descripción" },
  };
  const past = "2020-01-01T00:00:00Z",
    future = "2099-01-01T00:00:00Z";
  beforeAll(async () => {
    config = { ...readConfig(), CMS_HTTPS_ORIGINS: ["https://example.test"] };
    assertTestTarget(config);
    const db = connect(config);
    const schema = "mp04_" + randomUUID().replaceAll("-", "");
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
    const form = { email: "owner@example.test", password: randomUUID() };
    await bootstrap(store, form);
    await up({ context });
    await down({ context });
    await up({ context });
    await productsUp({ context });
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
  it("enforces authentication and read-only permissions across resources", async () => {
    for (const path of ["cms", "services", "gallery", "banners"]) {
      await api()
        .get(base + "/" + path)
        .expect(401);
      for (const role of [operator, auditor]) {
        await api()
          .get(base + "/" + path)
          .set(headers(role))
          .expect(200);
        await post(path, {}, role).expect(403);
      }
    }
    await post("cms", {
      ...section,
      content: { ...section.content, ownerEmail: "private" },
    }).expect(400);
    await post("cms", {
      ...section,
      content: { ...section.content, title: "<b>unsafe</b>" },
    }).expect(400);
  });
  it("isolates drafts, normalizes slugs, enforces versions and archives without deleting", async () => {
    const main = await upload("service");
    const form = { ...serviceData(main, "Revisión Técnica"), featured: true };
    const { id, slug } = (await post("services", form).expect(201)).body.data;
    const path = "services/" + id;
    expect(slug).toBe("revision-tecnica");
    await post("services", { ...form, slug: "revision-tecnica" }).expect(409);
    await read("services/" + slug).expect(404);
    await read(path).expect(404);
    await read("services?status=DRAFT").expect(400);
    expect((await read("services?q=Revis")).body.data.items).toHaveLength(0);
    const results = await Promise.all(
      [1, 2].map((order) => update(path, { order, version: 1 })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    await post(path + "/publish", { version: 2 }).expect(200);
    const item = (await read("services/" + slug).expect(200)).body.data;
    expect(item.price).toBe("10.00");
    expect(item.images[0].mediaId).toBe(main);
    for (const key of [
      "version",
      "status",
      "createdBy",
      "created_by",
      "storage_key",
      "updated_at",
      "priority",
      "archived_at",
    ])
      expect(item).not.toHaveProperty(key);
    await post(path + "/unpublish", { version: 3 }).expect(200);
    await read("services/" + slug).expect(404);
    await archive(path, 4).expect(200);
    await update(path, { version: 5, order: 4 }).expect(409);
    expect(
      (
        await api()
          .get(base + "/" + path)
          .set(headers(auditor))
      ).body.data.status,
    ).toBe("ARCHIVED");
    await read("services/" + slug).expect(404);
    const audit = await api()
      .get(base + "/audit")
      .query({ resourceId: id, resource: "service" })
      .set(headers(auditor))
      .expect(200);
    expect(
      audit.body.data.items.map((x: { action: string }) => x.action),
    ).toEqual([
      "service.archived",
      "service.unpublished",
      "service.published",
      "service.updated",
      "service.created",
    ]);
    expect(audit.text).not.toContain("Resumen");
    await expect(
      down({ context: store.db.getQueryInterface() }),
    ).rejects.toThrow();
  });
  it("rejects incompatible, private, missing and archived images", async () => {
    for (const id of [
      randomUUID(),
      await upload("receipt"),
      await upload("banner"),
    ])
      await post("services", serviceData(id, "invalid")).expect(400);
    const archived = await upload("service");
    await api()
      .delete(base + "/media/" + archived)
      .set(headers())
      .expect(200);
    await post("services", serviceData(archived, "invalid")).expect(400);
    const r = await post("services", {
      content: { ...service, name: "Borrador sin imagen" },
    }).expect(201);
    await post("services/" + r.body.data.id + "/publish", {
      version: 1,
    }).expect(400);
    await post("services", {
      content: { ...service, priceMode: "CONSULT" },
    }).expect(400);
  });
  it("validates banner links, scheduling and placement on home", async () => {
    const desktop = await upload("banner"),
      mobile = await upload("banner");
    const form = {
      placement: "HOME_HERO",
      content: { title: "Hero" },
      images: [image(desktop, "desktop"), image(mobile, "mobile")],
    };
    const banner = (target: string, type = "HTTPS") => ({
      ...form,
      content: { ...form.content, cta: { type, label: "Abrir", target } },
    });
    for (const bad of [
      "javascript:alert(1)",
      "data:text/html,test",
      "https://example.test.evil.com",
      "https://name@example.test",
    ])
      await post("banners", banner(bad)).expect(400);
    await post("banners", banner("//evil.test", "INTERNAL")).expect(400);
    await post("banners", {
      ...form,
      publishAt: future,
      unpublishAt: past,
    }).expect(400);
    const id = (
      await post("banners", {
        ...banner("https://example.test/oferta"),
        publishAt: future,
      }).expect(201)
    ).body.data.id;
    const path = "banners/" + id;
    await post(path + "/publish", { version: 1 }).expect(200);
    expect((await read("banners")).body.data.items).toHaveLength(0);
    await update(path, {
      version: 2,
      publishAt: past,
      unpublishAt: "2021-01-01T00:00:00Z",
    }).expect(200);
    expect((await read("home")).body.data.banners).toHaveLength(0);
    await update(path, { version: 3, unpublishAt: future }).expect(200);
    expect(
      (await read("banners?placement=HOME_HERO")).body.data.items[0].cta.url,
    ).toBe("https://example.test/oferta");
    expect((await read("home")).body.data.banners).toHaveLength(1);
    for (const asset of [desktop, mobile])
      await api()
        .delete(base + "/media/" + asset)
        .set(headers())
        .expect(409);
  });
  it("projects gallery and CMS, reuses contact settings and maintains image order", async () => {
    const one = await upload("gallery"),
      two = await upload("gallery");
    const images = [
      { ...image(one, "cover"), stage: "RESULT" },
      { ...image(two, "additional"), stage: "BEFORE" },
    ];
    const id = (
      await post("gallery", {
        featured: true,
        content: { title: "Mi proyecto", description: "Detalle" },
        images,
      }).expect(201)
    ).body.data.id;
    await post("gallery/" + id + "/publish", { version: 1 }).expect(200);
    expect(
      (await read("gallery/mi-proyecto").expect(200)).body.data.images.map(
        (x: { mediaId: string }) => x.mediaId,
      ),
    ).toEqual([one, two]);
    await api()
      .patch(base + "/settings")
      .set(headers())
      .send({ version: 0, whatsapp: "+51987654321", whatsappMessage: "Prueba" })
      .expect(200);
    const brand = await upload("branding");
    const cms = (
      await post("cms", {
        ...section,
        images: [image(brand, "section")],
        content: {
          ...section.content,
          cta: { label: "Mensaje", type: "WHATSAPP" },
        },
      }).expect(201)
    ).body.data.id;
    await post("cms", section).expect(409);
    await read("cms/ABOUT_US").expect(404);
    await post("cms/" + cms + "/publish", { version: 1 }).expect(200);
    expect((await read("cms/ABOUT_US")).body.data.cta.url).toContain(
      "wa.me/51987654321",
    );
    const home = (await read("home").expect(200)).body.data;
    expect(Object.keys(home).sort()).toEqual([
      "banners",
      "featured",
      "gallery",
      "sections",
      "services",
      "settings",
    ]);
    expect(home.gallery[0].slug).toBe("mi-proyecto");
    expect(home.sections[0].key).toBe("ABOUT_US");
    for (const asset of [one, two, brand])
      await api()
        .delete(base + "/media/" + asset)
        .set(headers())
        .expect(409);
  });
  it("protects all linked images and hides unavailable required assets consistently", async () => {
    const ids = await Promise.all(["a", "b", "c"].map(() => upload("service")));
    const form = {
      ...serviceData(ids[0]!, "especial"),
      images: ids.map((id, i) =>
        image(id, ["primary", "additional", "og"][i]!),
      ),
      featured: true,
    };
    const row = (await post("services", form).expect(201)).body.data;
    await post("services/" + row.id + "/publish", { version: 1 }).expect(200);
    for (const id of ids)
      await api()
        .delete(base + "/media/" + id)
        .set(headers())
        .expect(409);
    expect((await read("home")).body.data.services[0].slug).toBe("especial");
    await store.rows(
      "UPDATE media_assets SET status='failed' WHERE id=$1 RETURNING id",
      ids[0],
    );
    await read("services/especial").expect(404);
    expect(
      (await read("services?featured=true&q=Revis")).body.data.items,
    ).toHaveLength(0);
    expect((await read("home")).body.data.services).toHaveLength(0);
    expect(await new MediaService(store, config, disk).cleanup()).toBe(0);
  });
  it("serializes link versus archive by different actors", async () => {
    const id = await upload("service");
    const [link, archive] = await Promise.all([
      post("services", serviceData(id, "concurrent")),
      api()
        .delete(base + "/media/" + id)
        .set(headers(operator)),
    ]);
    expect([
      [201, 409],
      [400, 200],
    ]).toContainEqual([link.status, archive.status]);
    expect(
      await store.rows(
        "SELECT i.media_id FROM workshop_images i JOIN media_assets m ON m.id=i.media_id WHERE m.status='archived'",
      ),
    ).toHaveLength(0);
  });
  it("orders a bounded home, replaces image links and audits image order", async () => {
    const original = await upload("service"),
      replacement = await upload("service");
    const rows = [];
    for (let i = 0; i < 7; i++) {
      const created = await post("services", {
        ...serviceData(original, "limited-" + i),
        order: 100 - i,
        featured: true,
      }).expect(201);
      const path = "services/" + created.body.data.id;
      await post(path + "/publish", { version: 1 }).expect(200);
      rows.push(path);
    }
    const result = await read("home").expect(200);
    expect(
      result.body.data.services.map((item: { slug: string }) => item.slug),
    ).toEqual([
      "limited-6",
      "limited-5",
      "limited-4",
      "limited-3",
      "limited-2",
      "limited-1",
    ]);
    const updated = await update(rows[0]!, {
      version: 2,
      order: 0,
      images: [image(replacement, "primary"), image(original, "additional")],
    }).expect(200);
    expect((await read("home")).body.data.services[0].slug).toBe("limited-0");
    const audit = await api()
      .get(base + "/audit")
      .query({ resourceId: updated.body.data.id, action: "service.updated" })
      .set(headers(auditor))
      .expect(200);
    expect(audit.body.data.items[0].after_state).toMatchObject({
      order: 0,
      images: [{ mediaId: replacement }, { mediaId: original }],
    });
  });
  it("can withdraw a banner after the https allowlist changes", async () => {
    const desktop = await upload("banner");
    const row = await post("banners", {
      placement: "SERVICES",
      content: {
        title: "Notice",
        cta: {
          type: "HTTPS",
          label: "Go",
          target: "https://example.test/info",
        },
      },
      images: [image(desktop, "desktop")],
    }).expect(201);
    const path = "banners/" + row.body.data.id;
    await post(path + "/publish", { version: 1 }).expect(200);
    const previous = config.CMS_HTTPS_ORIGINS;
    try {
      config.CMS_HTTPS_ORIGINS = [];
      const list = await read("banners?placement=SERVICES").expect(200);
      expect(list.body.data.items[0].cta).toBeNull();
      await post(path + "/unpublish", { version: 2 }).expect(200);
    } finally {
      config.CMS_HTTPS_ORIGINS = previous;
    }
  });
  it("rolls back changes on audit failure", async () => {
    const mock = vi
      .spyOn(AuditService, "record")
      .mockRejectedValueOnce(Error("failure"));
    try {
      await post("cms", { ...section, key: "FAQ" }).expect(500);
    } finally {
      mock.mockRestore();
    }
    expect(
      await store.one(
        "SELECT id FROM workshop_entries WHERE section_key='FAQ'",
      ),
    ).toBeUndefined();
  });
});
