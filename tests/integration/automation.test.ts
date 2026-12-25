import { up as hardening } from "../../src/database/migrations/202612240005-auth-hardening.js";
import { up as protection } from "../../src/database/migrations/202612240006-cloud-readiness.js";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, rm, unlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { it, expect, describe, beforeAll, afterAll, vi } from "vitest";
import request from "supertest";
import sharp from "sharp";
import type { Sequelize } from "sequelize";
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
import { up as commerce } from "../../src/database/migrations/202612230006-commerce.js";
import { up as raffles } from "../../src/database/migrations/202612230007-raffles.js";
import { up as purchases } from "../../src/database/migrations/202612230008-purchases.js";
import { up as tickets } from "../../src/database/migrations/202612230009-tickets.js";
import { up as finance } from "../../src/database/migrations/202612230010-finance.js";
import { up as delivery } from "../../src/database/migrations/202612230011-delivery.js";
import { up as closing } from "../../src/database/migrations/202612230012-closing.js";
import {
  up,
  down,
} from "../../src/database/migrations/202612240001-automation.js";
import { up as reconciliation } from "../../src/database/migrations/202612240002-reconciliation.js";
import { up as operations } from "../../src/database/migrations/202612240003-operations.js";
import { up as scope } from "../../src/database/migrations/202612240004-transaction-scope.js";
import { Store } from "../../src/modules/identity/store.js";
import { bootstrap } from "../../src/modules/identity/accounts.js";
import { createApp } from "../../src/app.js";
import { LocalStorage } from "../../src/modules/media/storage.js";
import { MediaService } from "../../src/modules/media/media.service.js";
import { clock } from "../../src/modules/raffles/repository.js";
import { Scheduler, Worker } from "../../src/modules/automation/engine.js";
import {
  claim,
  fence,
  heartbeat,
  recover,
  schedule,
  settle,
  LeaseLostError,
  CancelRequestedError,
} from "../../src/modules/automation/repository.js";
import {
  handlerCodes,
  handlers,
} from "../../src/modules/automation/handlers.js";
describe.skipIf(!existsSync(".env.test"))("MP14 automation", () => {
  let config: Config,
    store: Store,
    schema: string,
    root: string,
    disk: LocalStorage,
    owner: string,
    operator: string,
    auditor: string,
    bytes: Buffer;
  const extra: Sequelize[] = [];
  const base = "/api/v1/admin";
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
  const post = (path: string, body: object, token = owner) =>
    api()
      .post(base + "/" + path)
      .set(headers(token))
      .send(body);
  const patch = (path: string, body: object, token = owner) =>
    api()
      .patch(base + "/" + path)
      .set(headers(token))
      .send(body);
  const get = (path: string, token = owner) =>
    api()
      .get(base + "/" + path)
      .set(headers(token));
  const create = async (path: string, body: object): Promise<string> =>
    (await post(path, body).expect(201)).body.data.id;
  // A second connection on the same schema stands in for another process.
  const spawn = () => {
    const db = connect(config);
    db.addHook("afterConnect", async (conn) => {
      if (!conn || typeof conn !== "object" || !("query" in conn))
        throw Error("Expected PG");
      await (conn.query as (sql: string) => Promise<unknown>)(
        "SET search_path TO " + schema,
      );
    });
    extra.push(db);
    return new Store(db);
  };
  const definition = (code: string) =>
    store.one<{ version: number; enabled: boolean }>(
      "SELECT version,enabled FROM automation_definitions WHERE code=$1",
      code,
    );
  const job = (id: string) =>
    store.one<{
      status: string;
      attempts: number;
      last_outcome: string | null;
      last_error: string | null;
      run_after: Date;
      lease_token: string | null;
      version: number;
    }>(
      "SELECT status,attempts,last_outcome,last_error,run_after,lease_token,version FROM automation_jobs WHERE id=$1",
      id,
    );
  const enable = async (code: string, extraFields: object = {}) => {
    const current = await definition(code);
    await patch("automation/" + code, {
      version: current!.version,
      reason: "Prueba sintetica",
      enabled: true,
      confirmSensitive: true,
      ...extraFields,
    }).expect(200);
  };
  const queue = async (code: string, payload?: object) => {
    const current = await definition(code);
    const body: Record<string, unknown> = {
      version: current!.version,
      reason: "Ejecucion manual de prueba",
    };
    if (payload) body.payload = payload;
    return create("automation/" + code + "/run", body);
  };
  const time = (at: string) =>
    vi.spyOn(clock, "now").mockReturnValue(new Date(at));
  const opensAt = "2030-01-02T00:00:00.000Z",
    closesAt = "2030-01-03T00:00:00.000Z",
    publishAt = "2030-01-01T00:00:00.000Z",
    drawAt = "2030-01-04T00:00:00.000Z";
  const data = (code: string) => ({
    code,
    name: code,
    summary: "Resumen",
    description: "Descripcion",
    unitPrice: "10.00",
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
  const upload = async (purpose: string): Promise<string> =>
    (
      await api()
        .post(base + "/media?purpose=" + purpose)
        .set(headers())
        .type("image/png")
        .send(bytes)
        .expect(201)
    ).body.data.id;
  // Completes every queued job so each engine scenario starts from a quiet queue.
  const quiesce = async () => {
    await store.rows(
      `UPDATE automation_jobs SET status='COMPLETED',finished_at=coalesce(finished_at,clock_timestamp()),
 last_outcome=coalesce(last_outcome,'COMPLETED'),lease_token=NULL,lease_until=NULL,deadline_at=NULL
 WHERE status IN ('PENDING','RETRY','RUNNING') RETURNING id`,
    );
  };
  const prepare = async (code: string) => {
    const id = await create("raffles", {
      ...data(code),
      images: [
        { mediaId: await upload("raffle"), slot: "primary", alt: "Foto" },
      ],
    });
    const path = "raffles/" + id;
    await create(path + "/prizes", {
      eventVersion: 1,
      name: "Premio",
      description: "Descripcion",
      deliveryConditions: "Ejemplo",
      position: 1,
    });
    const termsId = await create(path + "/terms", {
      eventVersion: 2,
      title: "Sintetico",
      content: [{ heading: "Ejemplo", body: "Contenido de prueba" }],
    });
    await post(path + "/terms/" + termsId + "/publish", {
      eventVersion: 3,
    }).expect(200);
    await post(path + "/publish", { version: 4 }).expect(200);
    await post(path + "/schedule", { version: 5 }).expect(200);
    return { id, path, termsId };
  };
  beforeAll(async () => {
    config = readConfig();
    assertTestTarget(config);
    const db = connect(config);
    schema = "mp14_" + randomUUID().replaceAll("-", "");
    db.addHook("afterConnect", async (conn) => {
      if (!conn || typeof conn !== "object" || !("query" in conn))
        throw Error("Expected PG");
      await (conn.query as (sql: string) => Promise<unknown>)(
        "SET search_path TO " + schema,
      );
    });
    store = new Store(db);
    expect(
      await store.one("SELECT current_user AS role,current_database() AS name"),
    ).toEqual({ role: config.DB_USER, name: config.DB_NAME });
    await db.query("CREATE SCHEMA " + schema);
    const context = db.getQueryInterface();
    for (const step of [
      identity,
      business,
      workshop,
      catalog,
      motorcycles,
      commerce,
      raffles,
      purchases,
      tickets,
      finance,
      delivery,
      closing,
    ])
      await step({ context });
    const form = { email: "owner@example.test", password: randomUUID() };
    await bootstrap(store, form);
    await up({ context });
    await down({ context });
    await up({ context });
    await reconciliation({ context });
    await operations({ context });
    await scope({ context });
    await hardening({ context });
    await protection({ context });
    root = await mkdtemp(join(tmpdir(), "crt-automation-"));
    disk = new LocalStorage(root, "test");
    bytes = await sharp({
      create: { width: 24, height: 16, channels: 3, background: "blue" },
    })
      .png()
      .toBuffer();
    const login = async (account: typeof form) =>
      "Bearer " +
      (await post("auth/login", account, "none").expect(200)).body.data
        .accessToken;
    owner = await login(form);
    const other = { email: "operator@example.test", password: randomUUID() };
    await post("accounts", other).expect(201);
    operator = await login(other);
    const reader = { email: "auditor@example.test", password: randomUUID() };
    const created = await post("accounts", reader).expect(201);
    await api()
      .put(base + "/accounts/" + created.body.data.id + "/role")
      .set(headers())
      .send({ role: "auditor" })
      .expect(200);
    auditor = await login(reader);
  }, 40000);
  afterAll(async () => {
    for (const db of extra) await db.close();
    if (store) await store.db.close();
    if (root) await rm(root, { recursive: true, force: true });
  });
  it("registers every definition, separates permissions and rejects abusive configuration", async () => {
    const listed = (await get("automation").expect(200)).body.data.items;
    expect(listed.map((x: { code: string }) => x.code).sort()).toEqual(
      [...handlerCodes].sort(),
    );
    expect(
      listed.filter((x: { sensitive: boolean }) => x.sensitive).length,
    ).toBeGreaterThan(0);
    await api()
      .get(base + "/automation")
      .expect(401);
    await get("automation", auditor).expect(200);
    await get("automation", operator).expect(403);
    await get("automation/jobs", auditor).expect(200);
    await get("automation/incidents", auditor).expect(200);
    await get("automation/schedule", auditor).expect(200);
    const version = (await definition("raffle.open"))!.version;
    for (const token of [operator, auditor])
      await patch(
        "automation/raffle.open",
        { version, reason: "Intento no autorizado", enabled: false },
        token,
      ).expect(403);
    for (const bad of [
      { frequencySeconds: 10 },
      { frequencySeconds: 90000 },
      { batchSize: 0 },
      { batchSize: 999 },
      { concurrency: 9 },
      { maxAttempts: 40 },
      { timeoutSeconds: 5 },
      { timeoutSeconds: 5000 },
      { priority: 0 },
      { unknownField: 1 },
    ])
      await patch("automation/raffle.open", {
        version,
        reason: "Fuera de rango",
        ...bad,
      }).expect(400);
    await patch("automation/raffle.open", {
      version,
      reason: "Sin cambios",
    }).expect(400);
    await patch("automation/unknown.handler", {
      version: 1,
      reason: "Inexistente",
      enabled: true,
    }).expect(404);
    await patch("automation/raffle.open", {
      version: version + 50,
      reason: "Version obsoleta",
      enabled: true,
    }).expect(409);
    // Sensitive automations stay disabled until an explicit confirmation.
    const legacy = (await definition("ticket.legacy"))!;
    expect(legacy.enabled).toBe(false);
    await patch("automation/ticket.legacy", {
      version: legacy.version,
      reason: "Habilitacion sin confirmar",
      enabled: true,
    }).expect(403);
    await post("automation/ticket.legacy/run", {
      version: legacy.version,
      reason: "Sin autorizacion explicita",
    }).expect(403);
  });
  it("plans persistently, deduplicates slots and never accumulates overdue work", async () => {
    const code = "delivery.recover";
    await store.rows(
      "UPDATE automation_definitions SET next_run_at=clock_timestamp()-interval '1 minute' WHERE code=$1 RETURNING code",
      code,
    );
    expect((await schedule(store)).created).toBeGreaterThanOrEqual(1);
    const first = await store.rows<{ id: string }>(
      "SELECT id FROM automation_jobs WHERE definition_code=$1 AND origin='SCHEDULER'",
      code,
    );
    expect(first.length).toBe(1);
    // A second cycle finds the slot already planned and creates nothing new.
    await store.rows(
      "UPDATE automation_definitions SET next_run_at=clock_timestamp()-interval '1 minute' WHERE code=$1 RETURNING code",
      code,
    );
    expect((await schedule(store)).created).toBe(0);
    expect(
      (
        await store.rows(
          "SELECT id FROM automation_jobs WHERE definition_code=$1 AND origin='SCHEDULER'",
          code,
        )
      ).length,
    ).toBe(1);
    // A long outage advances the plan past now instead of queueing every slot.
    await store.rows(
      "UPDATE automation_jobs SET status='COMPLETED',finished_at=clock_timestamp(),last_outcome='COMPLETED' WHERE definition_code=$1 RETURNING id",
      code,
    );
    await store.rows(
      "UPDATE automation_definitions SET next_run_at=clock_timestamp()-interval '12 hours' WHERE code=$1 RETURNING code",
      code,
    );
    await schedule(store);
    const after = await store.one<{ next_run_at: Date; pending: number }>(
      `SELECT d.next_run_at,(SELECT count(*)::int FROM automation_jobs j WHERE j.definition_code=d.code AND j.status='PENDING') pending
 FROM automation_definitions d WHERE d.code=$1`,
      code,
    );
    expect(after!.pending).toBe(1);
    expect(+after!.next_run_at).toBeGreaterThan(Date.now());
    // Paused and manual only definitions are never planned.
    const paused = await definition(code);
    await post("automation/" + code + "/pause", {
      version: paused!.version,
      reason: "Pausa administrativa",
    }).expect(200);
    await store.rows(
      "UPDATE automation_definitions SET next_run_at=clock_timestamp()-interval '1 minute' WHERE code IN ($1,'ticket.legacy') RETURNING code",
      code,
    );
    await store.rows(
      "UPDATE automation_jobs SET status='COMPLETED',finished_at=clock_timestamp(),last_outcome='COMPLETED' WHERE definition_code=$1 AND status='PENDING' RETURNING id",
      code,
    );
    await schedule(store);
    expect(
      await store.one(
        "SELECT id FROM automation_jobs WHERE definition_code=$1 AND status='PENDING'",
        code,
      ),
    ).toBeUndefined();
    expect(
      await store.one(
        "SELECT id FROM automation_jobs WHERE definition_code='ticket.legacy'",
      ),
    ).toBeUndefined();
    const resumed = await definition(code);
    await post("automation/" + code + "/resume", {
      version: resumed!.version,
      reason: "Reanudacion administrativa",
    }).expect(200);
    await post("automation/" + code + "/resume", {
      version: resumed!.version + 1,
      reason: "Reanudacion repetida",
    }).expect(409);
  });
  it("acquires with leases, enforces concurrency across processes and blocks expired attempts", async () => {
    const code = "delivery.events";
    await quiesce();
    const id = await queue(code);
    const other = spawn();
    const first = await claim(store, "worker-a", [code]);
    expect(first?.job.id).toBe(id);
    expect(first?.job.attempts).toBe(1);
    // The configured limit of one holds while another process tries to claim.
    await store.rows(
      "UPDATE automation_definitions SET next_run_at=clock_timestamp()-interval '1 minute' WHERE code=$1 RETURNING code",
      code,
    );
    await schedule(store);
    expect(await claim(other, "worker-b", [code])).toBeUndefined();
    await store.rows(
      `UPDATE automation_jobs SET status='COMPLETED',finished_at=clock_timestamp(),last_outcome='COMPLETED'
 WHERE definition_code=$1 AND origin='SCHEDULER' AND status='PENDING' RETURNING id`,
      code,
    );
    // Heartbeat keeps the lease alive and reports the live state.
    expect(await heartbeat(store, first!)).toBe("LIVE");
    // A fenced business transaction succeeds only while the lease is held.
    await store.atomic((tx) => fence(tx, first!));
    // Expiring the lease hands the job back and disables the old attempt.
    await store.rows(
      "UPDATE automation_jobs SET lease_until=clock_timestamp()-interval '1 second' WHERE id=$1 RETURNING id",
      id,
    );
    const recovered = await recover(store);
    expect(recovered.map((r) => r.id)).toContain(id);
    expect((await job(id))!.status).toBe("RETRY");
    expect((await job(id))!.last_outcome).toBe("ABANDONED");
    expect(
      await store.one(
        "SELECT outcome FROM automation_runs WHERE job_id=$1 AND ordinal=1",
        id,
      ),
    ).toEqual({ outcome: "ABANDONED" });
    expect(await settle(store, first!, "COMPLETED")).toBeUndefined();
    expect(await heartbeat(store, first!)).toBe("LOST");
    await expect(
      store.atomic((tx) => fence(tx, first!)),
    ).rejects.toBeInstanceOf(LeaseLostError);
    expect((await job(id))!.status).toBe("RETRY");
    // Another process can take the recovered job once it is due.
    await store.rows(
      "UPDATE automation_jobs SET run_after=clock_timestamp() WHERE id=$1 RETURNING id",
      id,
    );
    const second = await claim(other, "worker-b", [code]);
    expect(second?.job.id).toBe(id);
    expect(second?.job.attempts).toBe(2);
    expect(
      await settle(other, second!, "COMPLETED", undefined, { done: 1 }),
    ).toBe("COMPLETED");
    const detail = (await get("automation/jobs/" + id).expect(200)).body.data;
    expect(detail.status).toBe("COMPLETED");
    expect(detail.history.length).toBe(2);
    expect(detail.history[1].worker).toBe("worker-b");
  });
  it("retries with growing delay, fails definitively and honours cancellation", async () => {
    const code = "delivery.recover";
    await quiesce();
    await store.rows(
      "UPDATE automation_definitions SET max_attempts=2,timeout_seconds=10 WHERE code=$1 RETURNING code",
      code,
    );
    await store.rows(
      "UPDATE automation_jobs SET status='COMPLETED',finished_at=clock_timestamp(),last_outcome='COMPLETED' WHERE definition_code=$1 AND status IN ('PENDING','RETRY') RETURNING id",
      code,
    );
    const id = await queue(code);
    const first = await claim(store, "worker-a", [code]);
    expect(await settle(store, first!, "RETRY", "HANDLER_ERROR")).toBe("RETRY");
    const retried = await job(id);
    expect(retried!.status).toBe("RETRY");
    expect(+retried!.run_after).toBeGreaterThan(Date.now());
    await store.rows(
      "UPDATE automation_jobs SET run_after=clock_timestamp() WHERE id=$1 RETURNING id",
      id,
    );
    const second = await claim(store, "worker-a", [code]);
    expect(second?.job.attempts).toBe(2);
    expect(await settle(store, second!, "TIMEOUT", "TIMEOUT")).toBe("FAILED");
    expect((await job(id))!.last_error).toBe("TIMEOUT");
    expect(await claim(store, "worker-a", [code])).toBeUndefined();
    const failures = (await get("automation/failures").expect(200)).body.data
      .items;
    expect(failures.some((x: { id: string }) => x.id === id)).toBe(true);
    // An authorized retry clones the request instead of rewriting history.
    const failed = (await job(id))!;
    await post("automation/jobs/" + id + "/retry", {
      version: failed.version,
      reason: "Reintento autorizado",
    }).expect(201);
    const clone = (
      await store.rows<{ id: string; retry_of: string }>(
        "SELECT id,retry_of FROM automation_jobs WHERE retry_of=$1",
        id,
      )
    )[0];
    expect(clone?.retry_of).toBe(id);
    expect((await job(id))!.status).toBe("FAILED");
    // Cancellation is immediate while queued.
    const queued = (await job(clone!.id))!;
    await post("automation/jobs/" + clone!.id + "/cancel", {
      version: queued.version,
      reason: "Cancelacion administrativa",
    }).expect(200);
    expect((await job(clone!.id))!.status).toBe("CANCELLED");
    // Cancellation is cooperative while running.
    const running = await queue(code);
    const lease = await claim(store, "worker-a", [code]);
    const live = (await job(running))!;
    await post("automation/jobs/" + running + "/cancel", {
      version: live.version,
      reason: "Cancelacion en ejecucion",
    }).expect(200);
    expect(await heartbeat(store, lease!)).toBe("CANCEL");
    // A cancelled job abandoned by its worker must not stay queued forever.
    await store.rows(
      "UPDATE automation_jobs SET lease_until=clock_timestamp()-interval '1 second' WHERE id=$1 RETURNING id",
      running,
    );
    expect((await recover(store)).map((r) => r.status)).toContain("CANCELLED");
    await expect(
      store.atomic((tx) => fence(tx, lease!)),
    ).rejects.toBeInstanceOf(LeaseLostError);
    const again = await queue(code);
    const next = await claim(store, "worker-a", [code]);
    await post("automation/jobs/" + again + "/cancel", {
      version: (await job(again))!.version,
      reason: "Cancelacion en ejecucion",
    }).expect(200);
    // An accepted cancellation stops every later business write.
    await expect(store.atomic((tx) => fence(tx, next!))).rejects.toBeInstanceOf(
      CancelRequestedError,
    );
    expect(await settle(store, next!, "RETRY", "HANDLER_ERROR")).toBe(
      "CANCELLED",
    );
    await store.rows(
      "UPDATE automation_definitions SET max_attempts=3,timeout_seconds=60 WHERE code=$1 RETURNING code",
      code,
    );
  });
  it("runs the scheduled lifecycle, protects reservations with evidence and refills pools", async () => {
    await quiesce();
    time(publishAt);
    const event = await prepare("auto-pool");
    await enable("raffle.open");
    await enable("raffle.close");
    await enable("ticket.refill");
    const execute = async (code: string, payload?: object) => {
      const id = await queue(code, payload);
      await new Worker(store, {
        name: "worker-handlers",
        codes: [code],
      }).once();
      return job(id);
    };
    // Opening respects the schedule. Before the window nothing changes.
    expect((await execute("raffle.open"))!.status).toBe("COMPLETED");
    expect(
      await store.one("SELECT state FROM raffle_events WHERE id=$1", event.id),
    ).toEqual({ state: "SCHEDULED" });
    time(opensAt);
    expect((await execute("raffle.open"))!.status).toBe("COMPLETED");
    expect(
      await store.one("SELECT state FROM raffle_events WHERE id=$1", event.id),
    ).toEqual({ state: "OPEN" });
    expect(
      await store.one(
        "SELECT process FROM audit_logs WHERE resource_type='raffle_lifecycle' AND resource_id=$1 AND action='raffle_lifecycle.open' ORDER BY created_at DESC LIMIT 1",
        event.id,
      ),
    ).toEqual({ process: "automation.worker" });
    // Replenishment stays inside the configured block size.
    expect((await execute("ticket.refill"))!.status).toBe("COMPLETED");
    const pool = await store.one<{ generated: number }>(
      "SELECT generated FROM raffle_ticket_pools WHERE event_id=$1",
      event.id,
    );
    expect(pool!.generated).toBe(25);
    expect(
      await store.one(
        "SELECT count(*)::int AS total FROM raffle_tickets WHERE event_id=$1",
        event.id,
      ),
    ).toEqual({ total: 25 });
    // Reservations with submitted evidence survive the expiry sweep.
    const customer = await store.one<{ id: string }>(
      "INSERT INTO customers(first_name,last_name,country,email) VALUES('Ana','Prueba','PE','ana@example.test') RETURNING id",
    );
    await store.rows(
      "INSERT INTO customer_accounts(customer_id,email,password_hash) VALUES($1,'ana@example.test','synthetic') RETURNING customer_id",
      customer!.id,
    );
    const participant = await store.one<{ id: string }>(
      "INSERT INTO participants(customer_id,event_id) VALUES($1,$2) RETURNING id",
      customer!.id,
      event.id,
    );
    await store.rows(
      `INSERT INTO purchase_policies(event_id,min_units,max_units,duration_minutes,active_limit,expiry_policy,require_phone,require_document)
 VALUES($1,1,10,30,5,'RELEASE_UNPAID',false,false) RETURNING event_id`,
      event.id,
    );
    const method = await store.one<{ id: string }>(
      `INSERT INTO payment_methods(name,kind,currency,holder,destination,instructions,active,position)
 VALUES('Sintetico','YAPE','PEN','Titular','999999999','Instrucciones',true,0) RETURNING id`,
    );
    await store.rows(
      "INSERT INTO raffle_payment_methods(event_id,method_id) VALUES($1,$2) RETURNING event_id",
      event.id,
      method!.id,
    );
    const order = async (units: number) => {
      const row = await store.one<{ id: string; total: string }>(
        `INSERT INTO purchases(event_id,participant_id,customer_id,account_customer_id,units,unit_price,currency,event_version,policy_version,terms_id,accepted_at,expires_at,actor_key,idempotency_key,payload_digest)
 VALUES($1,$2,$3,$3,$4,'10.00','PEN',1,1,$5,$6,$7,$8,gen_random_uuid(),'synthetic') RETURNING id,total::text AS total`,
        event.id,
        participant!.id,
        customer!.id,
        units,
        event.termsId,
        new Date(Date.parse(opensAt) - 7200000),
        new Date(Date.parse(opensAt) - 3600000),
        "customer:" + randomUUID(),
      );
      await store.rows(
        "INSERT INTO purchase_reservations(purchase_id,event_id) VALUES($1,$2) RETURNING id",
        row!.id,
        event.id,
      );
      return row!;
    };
    const plain = await order(1);
    const protectedOrder = await order(2);
    const receipt = await store.one<{ id: string }>(
      `INSERT INTO media_assets(id,storage_key,original_name,mime,bytes,checksum,width,height,visibility,purpose,status,variants,receipt_purchase_id)
 VALUES(gen_random_uuid(),gen_random_uuid(),'receipt.png','image/png',10,repeat('a',64),24,16,'private','receipt','available','{}',$1) RETURNING id`,
      protectedOrder.id,
    );
    await store.rows(
      `INSERT INTO payment_attempts(purchase_id,event_id,method_id,destination_snapshot,expected,declared,currency,reference,operation_at,receipt_id,status)
 VALUES($1,$2,$3,$4,$5,$5,'PEN','REF-1',$6,$7,'SUBMITTED') RETURNING id`,
      protectedOrder.id,
      event.id,
      method!.id,
      JSON.stringify({ type: "YAPE", destination: "999999999" }),
      protectedOrder.total,
      new Date(Date.parse(opensAt) - 5400000),
      receipt!.id,
    );
    await enable("purchase.expire");
    expect((await execute("purchase.expire"))!.status).toBe("COMPLETED");
    expect(
      await store.one("SELECT status FROM purchases WHERE id=$1", plain.id),
    ).toEqual({ status: "EXPIRED" });
    expect(
      await store.one(
        "SELECT status FROM purchases WHERE id=$1",
        protectedOrder.id,
      ),
    ).toEqual({ status: "PENDING_PAYMENT" });
    expect(
      await store.one(
        "SELECT released_at FROM purchase_reservations WHERE purchase_id=$1",
        protectedOrder.id,
      ),
    ).toEqual({ released_at: null });
    // Closing applies once the sales window ends.
    time(closesAt);
    expect((await execute("raffle.close"))!.status).toBe("COMPLETED");
    expect(
      await store.one("SELECT state FROM raffle_events WHERE id=$1", event.id),
    ).toEqual({ state: "SALES_CLOSED" });
    vi.restoreAllMocks();
  }, 40000);
  it("blocks unauthorized legacy issuance, deduplicates incidents and verifies media", async () => {
    await quiesce();
    // LEGACY issuance refuses a scheduled origin even when the definition is on.
    await enable("ticket.legacy");
    const scheduled = await store.one<{ id: string }>(
      `INSERT INTO automation_jobs(definition_code,dedup_key,origin,priority,max_attempts,timeout_seconds,batch_size,scheduled_for)
 VALUES('ticket.legacy','ticket.legacy:forced','SCHEDULER',6,1,300,1,clock_timestamp()) RETURNING id`,
    );
    await new Worker(store, {
      name: "worker-legacy",
      codes: ["ticket.legacy"],
    }).once();
    const blocked = await job(scheduled!.id);
    expect(blocked!.status).toBe("FAILED");
    expect(blocked!.last_error).toBe("BUSINESS_CONFLICT");
    // Sensitive work cannot be replayed with a previous authorization.
    await post("automation/jobs/" + scheduled!.id + "/retry", {
      version: (await job(scheduled!.id))!.version,
      reason: "Reintento sensible",
    }).expect(403);
    // Detection records deduplicated incidents without repairing anything.
    await store.rows(
      "UPDATE automation_definitions SET next_run_at=clock_timestamp()-interval '30 days' WHERE code='purchase.expire' RETURNING code",
    );
    await enable("integrity.audit");
    for (const pass of [1, 2]) {
      const id = await queue("integrity.audit");
      await new Worker(store, {
        name: "worker-integrity",
        codes: ["integrity.audit"],
      }).once();
      expect((await job(id))!.status).toBe("COMPLETED");
      const incident = await store.one<{ occurrences: number }>(
        "SELECT occurrences FROM automation_incidents WHERE kind='AUTOMATION_DELAYED' AND reference='purchase.expire'",
      );
      expect(incident!.occurrences).toBe(pass);
    }
    const listed = (await get("automation/incidents").expect(200)).body.data
      .items;
    expect(
      listed.some((x: { kind: string }) => x.kind === "AUTOMATION_DELAYED"),
    ).toBe(true);
    // Media integrity marks an altered or missing object as failed.
    const asset = (
      await api()
        .post(base + "/media?purpose=raffle")
        .set(headers())
        .type("image/png")
        .send(bytes)
        .expect(201)
    ).body.data.id;
    const key = await store.one<{ storage_key: string }>(
      "SELECT storage_key FROM media_assets WHERE id=$1",
      asset,
    );
    await unlink(join(root, "public", key!.storage_key + ".thumbnail"));
    const media = new MediaService(store, config, disk);
    // The synthetic receipt has no stored file either, so both are reported.
    expect(await media.verify(50)).toMatchObject({ broken: 2 });
    expect(
      await store.one("SELECT status FROM media_assets WHERE id=$1", asset),
    ).toEqual({ status: "failed" });
  }, 40000);
  it("aborts a handler at its deadline and records the timeout", async () => {
    const code = "delivery.recover";
    await quiesce();
    await store.rows(
      "UPDATE automation_definitions SET timeout_seconds=10 WHERE code=$1 RETURNING code",
      code,
    );
    const original = handlers[code]!;
    handlers[code] = (ctx) =>
      new Promise((_resolve, reject) => {
        ctx.signal.addEventListener("abort", () => reject(new Error("abort")));
      });
    try {
      const id = await queue(code);
      await new Worker(store, { codes: [code] }).once();
      expect(await job(id)).toMatchObject({
        status: "RETRY",
        last_outcome: "TIMEOUT",
      });
    } finally {
      handlers[code] = original;
    }
  }, 20000);
  it("starts and stops the scheduler and worker loops without pending leases", async () => {
    await quiesce();
    const worker = new Worker(store, { name: "worker-loop", pollMs: 50 });
    const scheduler = new Scheduler(store, { pollMs: 50 });
    const running = Promise.all([worker.run(), scheduler.run()]);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await Promise.all([worker.stop(), scheduler.stop()]);
    await running;
    expect(
      await store.one(
        "SELECT id FROM automation_jobs WHERE status='RUNNING' AND lease_until>clock_timestamp()",
      ),
    ).toBeUndefined();
  }, 30000);
});
