import { up as hardening } from "../../src/database/migrations/202612240005-auth-hardening.js";
import { up as workshop } from "../../src/database/migrations/202612230003-workshop-cms.js";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, rm, readdir } from "node:fs/promises";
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
import {
  up,
  down,
} from "../../src/database/migrations/202612230002-business-media.js";
import { Store } from "../../src/modules/identity/store.js";
import { bootstrap } from "../../src/modules/identity/accounts.js";
import { createApp } from "../../src/app.js";
import { LocalStorage } from "../../src/modules/media/storage.js";
import { MediaService } from "../../src/modules/media/media.service.js";
import { AuditService } from "../../src/modules/audit/audit.service.js";
describe.skipIf(!existsSync(".env.test"))("MP03", () => {
  let config: Config,
    store: Store,
    root: string,
    disk: LocalStorage,
    owner: string,
    operator: string,
    adminId: string,
    bytes: Buffer;
  const base = "/api/v1/admin",
    pub = "/api/v1/public";
  const api = (c = config) =>
    request(
      createApp(c, async () => undefined, undefined, {
        db: store.db,
        storage: disk,
      }),
    );
  const headers = (token = owner) => ({
    Authorization: token,
    Origin: config.CORS_ORIGINS[0]!,
    "X-CRT-CSRF": "1",
  });
  const upload = (purpose = "branding", token = owner) =>
    api()
      .post(base + "/media?purpose=" + purpose)
      .set(headers(token))
      .set("X-File-Name", "../../example.png")
      .type("image/png")
      .send(bytes);
  beforeAll(async () => {
    config = readConfig();
    assertTestTarget(config);
    const db = connect(config);
    const schema = "mp03_" + randomUUID().replaceAll("-", "");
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
    const form = { email: "owner@example.test", password: randomUUID() };
    adminId = (await bootstrap(store, form)).id;
    await up({ context });
    await workshop({ context });
    root = await mkdtemp(join(tmpdir(), "crt-media-"));
    disk = new LocalStorage(root, "test");
    bytes = await sharp({
      create: { width: 32, height: 16, channels: 3, background: "teal" },
    })
      .png()
      .toBuffer();
    const login = async (data: typeof form) =>
      "Bearer " +
      (
        await api()
          .post(base + "/auth/login")
          .set(headers("none"))
          .send(data)
          .expect(200)
      ).body.data.accessToken;
    owner = await login(form);
    const other = { email: "operator@example.test", password: randomUUID() };
    await api()
      .post(base + "/accounts")
      .set(headers())
      .send(other)
      .expect(201);
    operator = await login(other);
  }, 20000);
  afterAll(async () => {
    if (store) await store.db.close();
    if (root) await rm(root, { recursive: true, force: true });
  });
  it("preserves existing admins and applies least privilege", async () => {
    await api()
      .get(base + "/settings")
      .expect(401);
    await api()
      .get(base + "/settings")
      .set(headers(operator))
      .expect(403);
    await api()
      .patch(base + "/settings")
      .set(headers(operator))
      .send({ version: 0, name: "ignored" })
      .expect(403);
    await api()
      .get(base + "/audit")
      .set(headers(operator))
      .expect(403);
    await api()
      .get(base + "/media")
      .set(headers(operator))
      .expect(200);
    await api()
      .post(base + "/media?purpose=gallery")
      .set(headers("none"))
      .type("image/png")
      .send(bytes)
      .expect(401);
    await api()
      .patch(base + "/settings")
      .set(headers())
      .send({ version: 0, secret: "never" })
      .expect(400);
    expect(
      await store.rows(
        "SELECT * FROM role_permissions WHERE permission='media.private.read'",
      ),
    ).toEqual([{ role: "owner", permission: "media.private.read" }]);
  });
  it("prevents concurrent lost updates, uses a public DTO and immutable redacted audit", async () => {
    const patch = () =>
      api()
        .patch(base + "/settings")
        .set(headers())
        .send({
          version: 0,
          name: "Example",
          legalName: "Internal",
          ruc: "00000000000",
          phones: ["+51987654321"],
          hours: { mon: [{ open: "08:00", close: "17:00" }] },
        });
    const results = await Promise.all([patch(), patch()]);
    expect(results.map((x) => x.status).sort()).toEqual([200, 409]);
    const r = await api()
      .get(pub + "/settings")
      .expect(200);
    expect(r.body.data.name).toBe("Example");
    for (const k of ["ruc", "legalName", "version", "id", "updated_by"])
      expect(r.body.data).not.toHaveProperty(k);
    const settings = (
      await api()
        .get(base + "/settings")
        .set(headers())
        .expect(200)
    ).body.data;
    expect(settings).toMatchObject({ version: 1, ruc: "00000000000" });
    const audit = await api()
      .get(base + "/audit")
      .query({
        actor: adminId,
        action: "settings.updated",
        resource: "settings",
        resourceId: settings.id,
        from: "2020-01-01T00:00:00Z",
        pageSize: 1,
      })
      .set(headers())
      .expect(200);
    expect(audit.body.data.items).toHaveLength(1);
    expect(audit.body.data.items[0]).toMatchObject({
      before_state: { version: 0 },
      after_state: { version: 1 },
      request_id: results.find((x) => x.status === 200)!.headers[
        "x-request-id"
      ],
    });
    for (const value of ["Internal", "00000000000", "987654321"])
      expect(audit.text).not.toContain(value);
    await api()
      .delete(base + "/audit/" + audit.body.data.items[0].id)
      .set(headers())
      .expect(404);
    await api()
      .patch(base + "/audit")
      .set(headers())
      .send({})
      .expect(404);
    await api()
      .get(base + "/audit?pageSize=500")
      .set(headers())
      .expect(400);
    await expect(
      down({ context: store.db.getQueryInterface() }),
    ).rejects.toThrow();
  });
  it("rolls back business update if audit fails", async () => {
    const r = await api()
      .get(base + "/settings")
      .set(headers());
    const { version, name } = r.body.data;
    const fail = vi
      .spyOn(AuditService, "record")
      .mockRejectedValueOnce(Error("audit unavailable"));
    try {
      await api()
        .patch(base + "/settings")
        .set(headers())
        .send({ version, name: "should roll back" })
        .expect(500);
    } finally {
      fail.mockRestore();
    }
    expect(
      (
        await api()
          .get(base + "/settings")
          .set(headers())
      ).body.data,
    ).toMatchObject({ version, name });
  });
  it("serves public derivatives only, protects references and archives idempotently", async () => {
    const r = await upload("branding", operator).expect(201);
    const { id, variants, original_name } = r.body.data;
    expect(original_name).toBe("example.png");
    expect(r.body.data).not.toHaveProperty("storage_key");
    expect(Object.keys(variants).sort()).toEqual([
      "large",
      "medium",
      "thumbnail",
    ]);
    const path = "/media/" + id;
    const img = await api()
      .get(pub + path + "/thumbnail")
      .expect(200)
      .expect("Content-Type", /webp/);
    expect((await sharp(img.body).metadata()).width).toBe(32);
    const version = (
      await api()
        .get(base + "/settings")
        .set(headers())
    ).body.data.version;
    await api()
      .patch(base + "/settings")
      .set(headers())
      .send({ version, logoId: id })
      .expect(200);
    await api()
      .delete(base + path)
      .set(headers())
      .expect(409);
    await api()
      .patch(base + "/settings")
      .set(headers())
      .send({ version: version + 1, logoId: null })
      .expect(200);
    await api()
      .delete(base + path)
      .set(headers())
      .expect(200);
    await api()
      .delete(base + path)
      .set(headers())
      .expect(200);
    await api()
      .get(pub + path + "/large")
      .expect(404);
  });
  it("keeps original private evidence owner-bound even with a second private reader", async () => {
    await upload("receipt", operator).expect(403);
    const r = await upload("receipt").expect(201);
    const path = "/media/" + r.body.data.id;
    await api()
      .get(pub + path + "/thumbnail")
      .expect(404);
    await api()
      .get(base + path + "/content")
      .expect(401);
    const result = await api()
      .get(base + path + "/content")
      .set(headers())
      .expect(200)
      .expect("Content-Disposition", /attachment/);
    expect(result.body).toEqual(bytes);
    await store.rows(
      "INSERT INTO role_permissions VALUES('operator','media.private.read') RETURNING role",
    );
    try {
      await api()
        .get(base + path + "/content")
        .set(headers(operator))
        .expect(404);
      await api()
        .get(base + path)
        .set(headers(operator))
        .expect(404);
      expect(
        (
          await api()
            .get(base + "/media")
            .set(headers(operator))
        ).text,
      ).not.toContain(r.body.data.id);
    } finally {
      await store.rows(
        "DELETE FROM role_permissions WHERE role='operator' AND permission='media.private.read' RETURNING role",
      );
    }
    const version = (
      await api()
        .get(base + "/settings")
        .set(headers())
    ).body.data.version;
    await api()
      .patch(base + "/settings")
      .set(headers())
      .send({ version, logoId: r.body.data.id })
      .expect(400);
  });
  it("rejects invalid uploads before publication", async () => {
    const url = base + "/media?purpose=product";
    await api()
      .post(url)
      .set(headers())
      .type("image/jpeg")
      .send(bytes)
      .expect(400);
    await api()
      .post(url)
      .set(headers())
      .type("image/svg+xml")
      .send("<svg/>")
      .expect(415);
    await api({ ...config, MEDIA_MAX_BYTES: 10 })
      .post(url)
      .set(headers())
      .type("image/png")
      .send(bytes)
      .expect(413);
    await api({ ...config, NODE_ENV: "production" })
      .post(url)
      .set(headers())
      .type("image/png")
      .send(bytes)
      .expect(503);
  });
  it("compensates partial writes and retries orphan cleanup safely", async () => {
    const media = new MediaService(store, config, disk);
    const files = async () => readdir(join(root, "public")).catch(() => []);
    const before = await files();
    const original = disk.write.bind(disk);
    const write = vi
      .spyOn(disk, "write")
      .mockImplementationOnce(original)
      .mockRejectedValueOnce(Error("write failed"));
    const remove = vi
      .spyOn(disk, "remove")
      .mockRejectedValueOnce(Error("busy"));
    try {
      await upload("gallery").expect(503);
    } finally {
      write.mockRestore();
      remove.mockRestore();
    }
    expect(
      await store.one(
        "SELECT status FROM media_assets WHERE purpose='gallery'",
      ),
    ).toEqual({ status: "failed" });
    expect(await media.cleanup()).toBe(1);
    expect(await media.cleanup()).toBe(0);
    expect(await files()).toEqual(before);
  });
  it("preserves previously available private evidence on integrity failure", async () => {
    const r = await upload("receipt").expect(201);
    const id = r.body.data.id;
    const row = await store.one<{ storage_key: string }>(
      "SELECT storage_key FROM media_assets WHERE id=$1",
      id,
    );
    const key = "private/" + row!.storage_key + ".original";
    const read = vi
      .spyOn(disk, "read")
      .mockResolvedValueOnce(Buffer.from("corrupt"));
    try {
      await api()
        .get(base + "/media/" + id + "/content")
        .set(headers())
        .expect(404);
    } finally {
      read.mockRestore();
    }
    await new MediaService(store, config, disk).cleanup();
    expect(await disk.read(key)).toEqual(bytes);
  });
  it("withdraws a missing file from availability", async () => {
    const r = await upload("banner").expect(201);
    const id = r.body.data.id;
    const row = await store.one<{ storage_key: string }>(
      "SELECT storage_key FROM media_assets WHERE id=$1",
      id,
    );
    await disk.remove("public/" + row!.storage_key + ".large");
    await api()
      .get(pub + "/media/" + id + "/large")
      .expect(404);
    expect(
      (
        await api()
          .get(base + "/media/" + id)
          .set(headers())
      ).body.data.status,
    ).toBe("failed");
  });
});
