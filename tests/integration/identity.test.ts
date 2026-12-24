import { up as hardening } from "../../src/database/migrations/202612240005-auth-hardening.js";
import { existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { it, beforeAll, afterAll, describe, expect, vi } from "vitest";
import request from "supertest";
import { readConfig, assertTestTarget } from "../../src/config/env.js";
import { connect } from "../../src/database/connection.js";
import {
  up,
  down,
} from "../../src/database/migrations/202612230001-admin-identity.js";
import { Store } from "../../src/modules/identity/store.js";
import { bootstrap } from "../../src/modules/identity/accounts.js";
import { Sessions } from "../../src/modules/identity/sessions.js";
import { Tokens } from "../../src/modules/identity/secrets.js";
import { Verification } from "../../src/modules/verification/engine.js";
import type {
  Context,
  Provider,
} from "../../src/modules/verification/provider.js";
import { createApp } from "../../src/app.js";

describe.skipIf(!existsSync(".env.test"))(
  "admin identity isolated schema",
  () => {
    let store: Store, sessions: Sessions, engine: Verification;
    let config: ReturnType<typeof readConfig>;
    const dbSchema = "mp02_" + randomUUID().replaceAll("-", "");
    const owner = { email: "owner@example.test", password: randomUUID() };
    const messages = new Map<string, string>();
    const fake: Provider = {
      kind: "test",
      mode: "local",
      async send(m) {
        messages.set(m.destination, m.secret);
        return "accepted";
      },
    };
    const providers = { EMAIL_LINK: fake, EMAIL_OTP: fake, SMS_OTP: fake };
    const base = "/api/v1/admin";
    const origin = { Origin: "http://localhost:4200", "X-CRT-CSRF": "1" };
    const api = () =>
      request(
        createApp(config, async () => undefined, undefined, {
          db: store.db,
          providers,
        }),
      );
    const login = async (form = owner) => {
      const r = await api()
        .post(base + "/auth/login")
        .set(origin)
        .send(form)
        .expect(200);
      return {
        access: "Bearer " + r.body.data.accessToken,
        cookie: String(r.headers["set-cookie"]).split(";")[0]!,
        flags: String(r.headers["set-cookie"]),
      };
    };
    const create = async () => {
      const { access } = await login();
      const form = {
        email: randomUUID() + "@example.test",
        password: randomUUID(),
      };
      const r = await api()
        .post(base + "/accounts")
        .set(origin)
        .set("Authorization", access)
        .send(form)
        .expect(201);
      return { form, id: String(r.body.data.id), access };
    };
    beforeAll(async () => {
      config = { ...readConfig(), SMS_DAILY_LIMIT: 10 };
      assertTestTarget(config);
      const db = connect(config);
      db.addHook("afterConnect", async (connection) => {
        if (
          !connection ||
          typeof connection !== "object" ||
          !("query" in connection) ||
          typeof connection.query !== "function"
        )
          throw Error("Postgres required");
        await connection.query("SET search_path TO " + dbSchema);
      });
      store = new Store(db);
      expect(
        await store.one(
          "SELECT current_user AS role,current_database() AS name",
        ),
      ).toEqual({ role: "crt_test", name: "clinica_racing_team_test" });
      await db.query("CREATE SCHEMA " + dbSchema);
      const context = db.getQueryInterface();
      await up({ context });
      await down({ context });
      await up({ context });
      await hardening({ context });
      const first = await Promise.allSettled([
        bootstrap(store, owner),
        bootstrap(store, owner),
      ]);
      expect(first.filter((v) => v.status === "fulfilled")).toHaveLength(1);
      sessions = new Sessions(
        store,
        new Tokens(Buffer.from(config.JWT_SECRET, "hex")),
      );
      engine = new Verification(store, config, providers);
    }, 20000);
    afterAll(async () => {
      if (store) await store.db.close();
    });
    it("refuses duplicate initialization and rollback over live evidence", async () => {
      await expect(
        bootstrap(store, { ...owner, email: "other@example.test" }),
      ).rejects.toThrow();
      await expect(
        down({ context: store.db.getQueryInterface() }),
      ).rejects.toThrow();
      expect(await store.rows("SELECT id FROM admins")).toHaveLength(1);
    });
    it("denies missing origin, missing CSRF header and invalid credentials uniformly", async () => {
      const client = api();
      await client
        .post(base + "/auth/login")
        .set("Origin", origin.Origin)
        .send(owner)
        .expect(403);
      await client
        .post(base + "/auth/login")
        .set("X-CRT-CSRF", "1")
        .send(owner)
        .expect(403);
      for (const email of [owner.email, "absent@example.test"]) {
        const r = await client
          .post(base + "/auth/login")
          .set(origin)
          .send({ email, password: "wrong" })
          .expect(401);
        expect(r.body.error.code).toBe("UNAUTHORIZED");
      }
      await client.get(base + "/accounts").expect(401);
    });
    it("rotates once and revokes replayed family without affecting another session", async () => {
      const a = await login(),
        b = await login();
      expect(a.flags).toMatch(/HttpOnly.*Secure.*SameSite=Strict/);
      const refresh = () =>
        api()
          .post(base + "/auth/refresh")
          .set(origin)
          .set("Cookie", a.cookie);
      const r = await refresh().expect(200);
      expect(r.headers["set-cookie"]).not.toEqual([a.flags]);
      await refresh().expect(401);
      await api()
        .get(base + "/auth/me")
        .set("Authorization", "Bearer " + r.body.data.accessToken)
        .expect(401);
      await api()
        .get(base + "/auth/me")
        .set("Authorization", b.access)
        .expect(200);
    });
    it("enforces inactivity and logout-all across devices", async () => {
      const { form, id } = await create();
      const a = await login(form);
      await store.rows(
        "UPDATE auth_sessions SET idle_until=now()-interval '1 second' WHERE admin_id=$1 RETURNING id",
        id,
      );
      await api()
        .get(base + "/auth/me")
        .set("Authorization", a.access)
        .expect(401);
      await api()
        .post(base + "/auth/refresh")
        .set(origin)
        .set("Cookie", a.cookie)
        .expect(401);
      const b = await login(form),
        c = await login(form);
      await api()
        .post(base + "/auth/logout-all")
        .set(origin)
        .set("Authorization", c.access)
        .expect(200);
      await api()
        .get(base + "/auth/me")
        .set("Authorization", b.access)
        .expect(401);
    });
    it("serializes concurrent renewals", async () => {
      const a = await login();
      const r = await Promise.all([
        sessions.rotate(a.cookie.split("=")[1]!).catch(() => null),
        sessions.rotate(a.cookie.split("=")[1]!).catch(() => null),
      ]);
      expect(r.filter(Boolean)).toHaveLength(1);
      await expect(sessions.rotate(r.find(Boolean)!.raw)).rejects.toThrow();
    });
    it("revokes individual sessions, logout and logout-all", async () => {
      const { form } = await create();
      const a = await login(form);
      const list = await api()
        .get(base + "/auth/sessions")
        .set("Authorization", a.access)
        .expect(200);
      await api()
        .delete(base + "/auth/sessions/" + list.body.data[0].id)
        .set(origin)
        .set("Authorization", a.access)
        .expect(200);
      await api()
        .get(base + "/auth/me")
        .set("Authorization", a.access)
        .expect(401);
      for (const action of ["logout", "logout-all"]) {
        const b = await login(form);
        await api()
          .post(base + "/auth/" + action)
          .set(origin)
          .set("Authorization", b.access)
          .expect(200);
        await api()
          .get(base + "/auth/me")
          .set("Authorization", b.access)
          .expect(401);
      }
    });
    it("prevents horizontal and vertical escalation and invalidates sessions after role changes", async () => {
      const { form, id, access } = await create(),
        other = await login(form);
      const list = await api()
        .get(base + "/auth/sessions")
        .set("Authorization", access);
      await api()
        .delete(base + "/auth/sessions/" + list.body.data[0].id)
        .set(origin)
        .set("Authorization", other.access)
        .expect(401);
      await api()
        .get(base + "/auth/me")
        .set("Authorization", access)
        .expect(200);
      await api()
        .get(base + "/security/events")
        .set("Authorization", other.access)
        .expect(403);
      const path = base + "/accounts/" + id + "/role";
      await api()
        .put(path)
        .set(origin)
        .set("Authorization", other.access)
        .send({ role: "auditor" })
        .expect(403);
      await api()
        .put(path)
        .set(origin)
        .set("Authorization", access)
        .send({ role: "owner" })
        .expect(400);
      await api()
        .put(path)
        .set(origin)
        .set("Authorization", access)
        .send({ role: "auditor" })
        .expect(200);
      await api()
        .get(base + "/auth/me")
        .set("Authorization", other.access)
        .expect(401);
      const auditor = await login(form);
      await api()
        .get(base + "/security/events")
        .set("Authorization", auditor.access)
        .expect(200);
      await api()
        .post(base + "/accounts")
        .set(origin)
        .set("Authorization", auditor.access)
        .send(form)
        .expect(403);
    });
    it.each(["disabled", "blocked"])("denies %s accounts", async (status) => {
      const { form, id, access } = await create();
      await api()
        .patch(base + "/accounts/" + id + "/status")
        .set(origin)
        .set("Authorization", access)
        .send({ status })
        .expect(200);
      await api()
        .post(base + "/auth/login")
        .set(origin)
        .send(form)
        .expect(401);
    });
    it("password change invalidates sessions", async () => {
      const { form } = await create();
      const a = await login(form);
      await api()
        .post(base + "/auth/password")
        .set(origin)
        .set("Authorization", a.access)
        .send({ currentPassword: form.password, newPassword: randomUUID() })
        .expect(200);
      await api()
        .get(base + "/auth/me")
        .set("Authorization", a.access)
        .expect(401);
    });
    const context = (): Context => ({
      subject: "test:" + randomUUID(),
      channel: "EMAIL_OTP",
      ip: randomUUID(),
      purpose: "EMAIL_VERIFICATION",
      destination: randomUUID() + "@example.test",
    });
    const use = (c: Context, secret: string, ver = engine) =>
      store.atomic((tx) => ver.consume(tx, c, secret));
    const age = (c: Context) =>
      store.rows(
        "UPDATE verification_challenges SET created_at=created_at-interval '61 seconds' WHERE subject=$1 RETURNING id",
        c.subject,
      );
    it("isolates purposes and consumes an OTP only once under concurrency", async () => {
      const c = context();
      expect(await engine.request(c)).toBe(true);
      const code = messages.get(c.destination)!;
      expect(code).toMatch(/^\d{6}$/);
      expect(await use({ ...c, purpose: "PASSWORD_RESET" }, code)).toBe(false);
      expect(await use(c, "invalid")).toBe(false);
      expect((await Promise.all([use(c, code), use(c, code)])).sort()).toEqual([
        false,
        true,
      ]);
      expect(await use(c, code)).toBe(false);
    });
    it("expires challenges", async () => {
      const c = context();
      await engine.request(c);
      await store.rows(
        "UPDATE verification_challenges SET expires_at=now()-interval '1 second' WHERE subject=$1 RETURNING id",
        c.subject,
      );
      expect(await use(c, messages.get(c.destination)!)).toBe(false);
    });
    it("enforces resend cooldown, invalidation and cumulative attempts", async () => {
      const c = context();
      await engine.request(c);
      expect(await engine.request(c)).toBe(false);
      for (let i = 0; i < 4; i++) expect(await use(c, "invalid")).toBe(false);
      await age(c);
      expect(await engine.request(c)).toBe(true);
      expect(
        await store.one(
          "SELECT id FROM verification_challenges WHERE subject=$1 AND status='revoked'",
          c.subject,
        ),
      ).toBeTruthy();
      await use(c, "invalid");
      expect(await use(c, messages.get(c.destination)!)).toBe(false);
      await age(c);
      expect(await engine.request(c)).toBe(false);
    });
    it("permits no more than three resends in 15 minutes", async () => {
      const c = context();
      for (let i = 0; i < 4; i++) {
        expect(await engine.request(c)).toBe(true);
        await age(c);
      }
      expect(await engine.request(c)).toBe(false);
    });
    it("keeps disabled and failed deliveries unusable", async () => {
      const c = context();
      const failed = new Verification(store, config, {
        EMAIL_OTP: {
          kind: "test",
          mode: "local",
          async send() {
            throw Error("failure");
          },
        },
      });
      expect(await failed.request(c)).toBe(false);
      expect(await use(c, "invalid", failed)).toBe(false);
      expect(
        await store.one(
          "SELECT status FROM verification_challenges WHERE subject=$1",
          c.subject,
        ),
      ).toEqual({ status: "failed" });
    });
    it("rejects repeated sends for one destination across identities and caps IP volume", async () => {
      const c = context();
      expect(await engine.request(c)).toBe(true);
      expect(
        await engine.request({ ...context(), destination: c.destination }),
      ).toBe(false);
      for (let i = 0; i < 9; i++)
        expect(await engine.request({ ...context(), ip: c.ip })).toBe(true);
      expect(await engine.request({ ...context(), ip: c.ip })).toBe(false);
    });
    it("supports managed codes, SMS quota and delivery status", async () => {
      const c: Context = {
        ...context(),
        channel: "SMS_OTP",
        purpose: "PHONE_VERIFICATION",
        destination: "+51987654321",
      };
      const managed = new Verification(
        store,
        { ...config, SMS_DAILY_LIMIT: 1 },
        {
          SMS_OTP: {
            kind: "test",
            mode: "managed",
            async start() {
              return { reference: "reference", delivery: "accepted" };
            },
            async verify(ref, value) {
              return ref === "reference" && value === "123456";
            },
          },
        },
      );
      expect(await managed.request(c)).toBe(true);
      expect(
        await store.one(
          "SELECT delivery,digest FROM verification_challenges WHERE subject=$1",
          c.subject,
        ),
      ).toEqual({ delivery: "accepted", digest: null });
      expect(await use(c, "123456", managed)).toBe(true);
      expect(
        await managed.request({
          ...c,
          subject: randomUUID(),
          destination: "+14155552671",
        }),
      ).toBe(false);
    });
    it("verifies email before recovery, avoids enumeration and revokes all sessions", async () => {
      const { form } = await create(),
        a = await login(form);
      const endpoint = base + "/auth/recovery";
      const ask = (email: string) =>
        api()
          .post(endpoint + "/request")
          .set(origin)
          .send({ email })
          .expect(200);
      const missing = await ask("nobody@example.test");
      const unverified = await ask(form.email);
      expect(unverified.body).toEqual(missing.body);
      const verification = base + "/auth/verification/";
      const r = await api()
        .post(verification + "request")
        .set(origin)
        .set("Authorization", a.access)
        .send({ channel: "EMAIL_OTP" })
        .expect(200);
      const otp = messages.get(form.email)!;
      expect(r.text).not.toContain(otp);
      await api()
        .post(verification + "confirm")
        .set(origin)
        .set("Authorization", a.access)
        .send({ channel: "EMAIL_OTP", proof: otp })
        .expect(200);
      await age({
        ...context(),
        subject:
          "admin:" +
          (
            await api()
              .get(base + "/auth/me")
              .set("Authorization", a.access)
          ).body.data.id,
      });
      const found = await ask(form.email);
      expect(found.body).toEqual(missing.body);
      await vi.waitFor(() => expect(messages.get(form.email)).toHaveLength(43));
      const data = {
        email: form.email,
        proof: messages.get(form.email),
        newPassword: randomUUID(),
      };
      const disabled = request(
        createApp(config, async () => undefined, undefined, { db: store.db }),
      );
      await disabled
        .post(endpoint + "/confirm")
        .set(origin)
        .send(data)
        .expect(400);
      await api()
        .post(endpoint + "/confirm")
        .set(origin)
        .send(data)
        .expect(200);
      await api()
        .post(endpoint + "/confirm")
        .set(origin)
        .send(data)
        .expect(400);
      await api()
        .get(base + "/auth/me")
        .set("Authorization", a.access)
        .expect(401);
      await login({ ...form, password: data.newPassword });
    });
  },
);
