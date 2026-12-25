import { up as hardening } from "../../src/database/migrations/202612240005-auth-hardening.js";
import { up as protection } from "../../src/database/migrations/202612240006-cloud-readiness.js";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import {
  assertTestTarget,
  readConfig,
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
import { up as automation } from "../../src/database/migrations/202612240001-automation.js";
import { up as reconciliation } from "../../src/database/migrations/202612240002-reconciliation.js";
import {
  down,
  up,
} from "../../src/database/migrations/202612240003-operations.js";
import { up as scope } from "../../src/database/migrations/202612240004-transaction-scope.js";
import { createApp } from "../../src/app.js";
import { Store } from "../../src/modules/identity/store.js";
import { bootstrap } from "../../src/modules/identity/accounts.js";
import { LocalStorage } from "../../src/modules/media/storage.js";
import { Scheduler, Worker } from "../../src/modules/automation/engine.js";
import { handlers } from "../../src/modules/automation/handlers.js";
import {
  raise,
  type Severity,
} from "../../src/modules/automation/incidents.js";
import { recover } from "../../src/modules/automation/repository.js";
import {
  dispatchAlerts,
  enqueue,
  PER_MINUTE,
} from "../../src/modules/operations/alerts.js";
import { telegramHealth } from "../../src/modules/operations/health.js";
import {
  checkPeers,
  checkProviders,
} from "../../src/modules/operations/monitor.js";
import {
  testTelegram,
  type SendResult,
} from "../../src/modules/operations/telegram.js";
import { startChild } from "../helpers/child.js";

describe.skipIf(!existsSync(".env.test"))("MP16 operations", () => {
  let config: Config,
    store: Store,
    schema: string,
    root: string,
    disk: LocalStorage,
    owner: string,
    operator: string,
    auditor: string;
  const base = "/api/v1/admin";
  const api = () =>
    request(
      createApp(config, async () => undefined, undefined, {
        db: store.db,
        storage: disk,
      }),
    );
  const headers = (token: string) => ({
    Authorization: token,
    Origin: config.CORS_ORIGINS[0]!,
    "X-CRT-CSRF": "1",
  });
  const get = (path: string, token = owner) =>
    api()
      .get(base + "/" + path)
      .set(headers(token));
  const post = (path: string, body: object, token = owner) =>
    api()
      .post(base + "/" + path)
      .set(headers(token))
      .send(body);
  const trace = () => ({
    process: "automation.worker" as const,
    requestId: randomUUID(),
  });
  const report = (
    reference: string,
    severity: Severity = "ERROR",
    detail: Record<string, unknown> = {},
  ) =>
    store.atomic((tx) =>
      raise(tx, trace(), "CAPACITY_MISMATCH", reference, severity, detail),
    );
  const incident = (id: string) =>
    store.one<{
      id: string;
      status: string;
      severity: string;
      occurrences: number;
      version: number;
    }>("SELECT * FROM automation_incidents WHERE id=$1", id);
  const count = async (sql: string, ...bind: unknown[]) =>
    (await store.one<{ n: number }>(`SELECT count(*)::int n ${sql}`, ...bind))!
      .n;
  const enable = (code: string) =>
    store.rows(
      "UPDATE automation_definitions SET enabled=true,paused_at=NULL,paused_by=NULL WHERE code=$1 RETURNING code",
      code,
    );
  const quiesce = () =>
    store.rows(
      `UPDATE automation_jobs SET status='COMPLETED',finished_at=coalesce(finished_at,clock_timestamp()),
 lease_token=NULL,lease_until=NULL,deadline_at=NULL WHERE status IN ('PENDING','RETRY','RUNNING') RETURNING id`,
    );
  const queue = async (code: string, maxAttempts = 3) =>
    (await store.one<{ id: string }>(
      `INSERT INTO automation_jobs(definition_code,dedup_key,origin,priority,max_attempts,timeout_seconds,batch_size,requested_by)
 SELECT $1,$2,'MANUAL',1,$3,60,5,(SELECT id FROM admins ORDER BY created_at LIMIT 1) RETURNING id`,
      code,
      code + ":" + randomUUID(),
      maxAttempts,
    ))!.id;
  const job = (id: string) =>
    store.one<{
      status: string;
      version: number;
      attempts: number;
      last_outcome: string;
    }>("SELECT * FROM automation_jobs WHERE id=$1", id);
  const expire = (id: string) =>
    store.rows(
      "UPDATE automation_jobs SET lease_until=clock_timestamp()-interval '1 second' WHERE id=$1 RETURNING id",
      id,
    );
  const ready = (id: string) =>
    store.rows(
      "UPDATE automation_jobs SET run_after=clock_timestamp() WHERE id=$1 RETURNING id",
      id,
    );
  // Removes the one second spacing between sends to the same chat.
  const later = () =>
    store.rows(
      "UPDATE alert_attempts SET started_at=started_at-interval '2 minutes' RETURNING delivery_id",
    );
  const clearAlerts = async () => {
    await store.rows("DELETE FROM alert_attempts RETURNING delivery_id");
    await store.rows("DELETE FROM alert_deliveries RETURNING id");
    await store.rows(
      "UPDATE automation_incidents SET notify=NULL,last_alert_at=NULL RETURNING id",
    );
    await store.rows("UPDATE recovery_requests SET alerted=true RETURNING id");
  };
  const command = (
    targetType: string,
    targetId: string,
    version: number,
    extra: object = {},
  ) => ({
    targetType,
    targetId,
    version,
    reason: "Revision operativa",
    idempotencyKey: randomUUID(),
    ...extra,
  });

  beforeAll(async () => {
    config = readConfig();
    assertTestTarget(config);
    const db = connect(config);
    schema = "mp16_" + randomUUID().replaceAll("-", "");
    db.addHook("afterConnect", async (conn) => {
      await (conn as { query: (sql: string) => Promise<unknown> }).query(
        "SET search_path TO " + schema,
      );
    });
    store = new Store(db);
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
    await automation({ context });
    await reconciliation({ context });
    // Upgrade from MP15 with existing incidents, reverse and apply again.
    await store.rows(
      `INSERT INTO automation_incidents(kind,reference,severity) VALUES
 ('LEGACY_PENDING','old-low','LOW'),('LEGACY_PENDING','old-medium','MEDIUM'),('LEGACY_PENDING','old-high','HIGH') RETURNING id`,
    );
    const levels = async () =>
      (
        await store.rows<{ severity: string }>(
          "SELECT severity FROM automation_incidents ORDER BY reference",
        )
      ).map((r) => r.severity);
    await up({ context });
    expect(await levels()).toEqual(["ERROR", "INFO", "WARNING"]);
    await down({ context });
    expect(await levels()).toEqual(["HIGH", "LOW", "MEDIUM"]);
    await up({ context });
    await scope({ context });
    await hardening({ context });
    await protection({ context });
    root = await mkdtemp(join(tmpdir(), "crt-operations-"));
    disk = new LocalStorage(root, "test");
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
      .set(headers(owner))
      .send({ role: "auditor" })
      .expect(200);
    auditor = await login(reader);
  }, 60000);
  afterAll(async () => {
    if (store) await store.db.close();
    if (root) await rm(root, { recursive: true, force: true });
  });

  it("separates acknowledgement from resolution and reopens with history", async () => {
    const id = await report("event-a", "ERROR", {
      capacity: 5,
      email: "person@example.test",
      note: "Texto libre con datos",
    });
    expect(await report("event-a", "WARNING")).toBe(id);
    expect(await incident(id)).toMatchObject({
      status: "OPEN",
      severity: "ERROR",
      occurrences: 2,
    });
    const first = (
      await store.one<{ detail: object }>(
        "SELECT detail FROM automation_incidents WHERE id=$1",
        id,
      )
    )?.detail;
    expect(JSON.stringify(first)).not.toContain("example.test");
    const path = "operations/incidents/" + id;
    const body = async () => ({
      version: (await incident(id))!.version,
      reason: "Revisado",
    });
    for (const token of [operator, auditor])
      await post(path + "/acknowledge", await body(), token).expect(403);
    await api()
      .get(base + "/" + path)
      .expect(401);
    await post(path + "/acknowledge", { version: 1, reason: "Antiguo" }).expect(
      409,
    );
    await post(path + "/acknowledge", await body()).expect(200);
    await post(path + "/acknowledge", await body()).expect(409);
    await report("event-a", "CRITICAL");
    expect(await incident(id)).toMatchObject({
      status: "ACKNOWLEDGED",
      severity: "CRITICAL",
    });
    await post(path + "/resolve", await body()).expect(200);
    await post(path + "/resolve", await body()).expect(409);
    await report("event-a");
    expect(await incident(id)).toMatchObject({
      status: "OPEN",
      occurrences: 4,
    });
    const detail = (await get(path, auditor).expect(200)).body.data;
    expect(detail.fingerprint).toBe("CAPACITY_MISMATCH:event-a");
    expect(detail.acknowledgedAt).toBeNull();
    expect(
      detail.history.map((h: { action: string }) => h.action).sort(),
    ).toEqual([
      "ACKNOWLEDGED",
      "OPENED",
      "REOPENED",
      "RESOLVED",
      "SEVERITY_RAISED",
    ]);
    expect(
      await count(
        "FROM audit_logs WHERE resource_type='automation_incident' AND actor_id IS NOT NULL",
      ),
    ).toBe(2);
    const listed = await get(
      "automation/incidents?severity=ERROR&status=OPEN&kind=CAPACITY_MISMATCH",
    ).expect(200);
    expect(listed.body.data.items).toHaveLength(1);
  });

  it("never silences an outage that returns after a resolution", async () => {
    await clearAlerts();
    const telegram = testTelegram(async () => ({
      outcome: "SENT",
      externalId: "9",
    }));
    const resolve = async (id: string) =>
      post("operations/incidents/" + id + "/resolve", {
        version: (await incident(id))!.version,
        reason: "Restablecido",
      }).expect(200);
    for (const [name, severity, queued] of [
      ["outage-critical", "CRITICAL", 1],
      ["outage-error", "ERROR", 0],
    ] as const) {
      const id = await report(name, severity);
      expect(await enqueue(store, telegram)).toBe(1);
      await resolve(id);
      expect(await enqueue(store, telegram)).toBe(1);
      await report(name, severity);
      expect(await enqueue(store, telegram)).toBe(queued);
      // A deferred reopening is sent once the cooldown ends.
      await store.rows(
        "UPDATE automation_incidents SET last_alert_at=last_alert_at-interval '2 hours' WHERE id=$1 RETURNING id",
        id,
      );
      expect(await enqueue(store, telegram)).toBe(1 - queued);
    }
  });

  it("raises definitive job failures and escalates repeated ones", async () => {
    const code = "delivery.recover";
    await quiesce();
    await enable(code);
    const original = handlers[code]!;
    handlers[code] = async () => {
      throw Error("synthetic");
    };
    try {
      for (let i = 0; i < 3; i++) {
        await queue(code, 1);
        await new Worker(store, { codes: [code] }).once();
      }
    } finally {
      handlers[code] = original;
    }
    expect(
      await store.one(
        "SELECT severity,occurrences,automation_code FROM automation_incidents WHERE kind='AUTOMATION_FAILED'",
      ),
    ).toEqual({ severity: "CRITICAL", occurrences: 3, automation_code: code });
  });

  it("reports metrics and provider states without probing anything", async () => {
    await quiesce();
    await queue("raffle.open");
    await store.rows(
      "UPDATE automation_jobs SET run_after=clock_timestamp()-interval '90 seconds' WHERE status='PENDING' RETURNING id",
    );
    const data = (await get("operations/overview", auditor).expect(200)).body
      .data;
    expect(data.definitions.registered).toBe(14);
    expect(data.definitions.enabled + data.definitions.disabled).toBe(14);
    expect(data.queue.pending).toBe(1);
    expect(data.queue.oldestReadySeconds).toBeGreaterThanOrEqual(90);
    expect(data.last24Hours.failed).toBe(3);
    expect(data.duration.runs).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(data)).not.toContain("payload");
    const states = Object.fromEntries(
      data.providers.map((p: { name: string; status: string }) => [
        p.name,
        p.status,
      ]),
    );
    expect(states).toMatchObject({
      EMAIL: "NOT_CONFIGURED",
      TELEGRAM: "DISABLED",
      OCR: "DISABLED",
      PAYCAP: "DISABLED",
      AUTOMATION_WORKER: "UNKNOWN",
    });
    for (const path of ["metrics", "processes", "providers", "alerts"])
      await get("operations/" + path, operator).expect(403);
    await checkProviders(store, undefined, "");
    await checkProviders(store, undefined, "");
    expect(
      await count("FROM automation_incidents WHERE kind='PROVIDER_OUTAGE'"),
    ).toBe(0);
    for (const pass of [1, 2]) {
      await checkProviders(store, undefined, join(root, "missing-" + "ocr"));
      expect(
        await store.one(
          "SELECT provider,occurrences FROM automation_incidents WHERE kind='PROVIDER_OUTAGE'",
        ),
        "pass " + pass,
      ).toEqual({ provider: "OCR", occurrences: 1 });
    }
  });

  it("delivers deduplicated, filtered, rate limited Telegram alerts", async () => {
    await clearAlerts();
    const sent: string[] = [];
    let result: SendResult = { outcome: "SENT", externalId: "1" };
    const telegram = testTelegram(
      async (chat, text) => {
        sent.push(chat + "|" + text);
        return result;
      },
      ["1001", "2002"],
    );
    await report("quiet", "WARNING");
    await report("loud");
    expect(await enqueue(store, telegram)).toBe(2);
    expect(await enqueue(store, telegram)).toBe(0);
    // A recurrence inside the cooldown is suppressed, an escalation is not.
    await report("loud");
    expect(await enqueue(store, telegram)).toBe(0);
    await report("loud", "CRITICAL");
    expect(await enqueue(store, telegram)).toBe(2);
    await Promise.all([
      dispatchAlerts(store, telegram),
      dispatchAlerts(store, telegram),
    ]);
    await later();
    await dispatchAlerts(store, telegram);
    expect(sent).toHaveLength(4);
    expect(sent.join()).not.toMatch(/example\.test|password|token/i);
    const listed = (await get("operations/alerts", auditor).expect(200)).body
      .data.items;
    expect(listed[0].destination).toMatch(/^\*\*\*\d{3}$/);
    expect(JSON.stringify(listed)).not.toContain("1001");
    // Flood control delays the whole chat for the announced time.
    await later();
    result = { outcome: "TEMPORARY", error: "RATE_LIMITED", retryAfter: 120 };
    await report("limited");
    await enqueue(store, telegram);
    await dispatchAlerts(store, telegram);
    expect(
      await count(
        "FROM alert_deliveries WHERE status='TEMPORARY' AND next_attempt_at>clock_timestamp()+interval '100 seconds'",
      ),
    ).toBe(2);
    await later();
    const before = sent.length;
    await dispatchAlerts(store, telegram);
    expect(sent).toHaveLength(before);
    // Permanent and uncertain outcomes are never retried on their own.
    for (const [name, outcome] of [
      ["permanent", "PERMANENT"],
      ["uncertain", "UNCERTAIN"],
    ] as const) {
      await clearAlerts();
      result = { outcome, error: "SYNTHETIC" };
      await report(name);
      await enqueue(store, telegram);
      await dispatchAlerts(store, telegram);
      await later();
      const calls = sent.length;
      await dispatchAlerts(store, telegram);
      expect(sent).toHaveLength(calls);
      expect(
        await count("FROM alert_deliveries WHERE status=$1", outcome),
      ).toBe(2);
    }
    expect((await telegramHealth(store, telegram)).status).toBe("DEGRADED");
    // The per minute budget holds back further sends to a chat.
    await clearAlerts();
    result = { outcome: "SENT", externalId: "2" };
    const single = testTelegram(telegram.transport!, ["1001"]);
    await report("budget");
    await enqueue(store, single);
    await store.rows(
      `INSERT INTO alert_attempts(delivery_id,ordinal,chat_id,started_at)
 SELECT (SELECT id FROM alert_deliveries LIMIT 1),n+100,'1001',clock_timestamp()-interval '30 seconds'
 FROM generate_series(1,$1::int) n RETURNING delivery_id`,
      PER_MINUTE,
    );
    expect(await dispatchAlerts(store, single)).toBe(0);
    // A disabled channel discards requests instead of hoarding them.
    await clearAlerts();
    await report("disabled");
    expect(await enqueue(store, { ...telegram, enabled: false })).toBe(0);
    expect(await enqueue(store, telegram)).toBe(0);
  });

  it("recovers failed work once, with audit, and rejects unsafe requests", async () => {
    await quiesce();
    await clearAlerts();
    const code = "raffle.open";
    await enable(code);
    const failed = await queue(code, 1);
    await store.rows(
      "UPDATE automation_jobs SET status='FAILED',finished_at=clock_timestamp(),attempts=1 WHERE id=$1 RETURNING id",
      failed,
    );
    const version = (await job(failed))!.version;
    const eligibility = (
      await get(
        "operations/recovery/eligibility?targetType=JOB&targetId=" + failed,
      ).expect(200)
    ).body.data;
    expect(eligibility).toMatchObject({ eligible: true, code: "ELIGIBLE" });
    for (const token of [operator, auditor])
      await post(
        "operations/recovery",
        command("JOB", failed, version),
        token,
      ).expect(403);
    const request_ = command("JOB", failed, version);
    const both = await Promise.all([
      post("operations/recovery", request_),
      post("operations/recovery", command("JOB", failed, version)),
    ]);
    expect(both.map((r) => r.body.data.status).sort()).toEqual([
      "COMPLETED",
      "REJECTED",
    ]);
    expect(await count("FROM automation_jobs WHERE retry_of=$1", failed)).toBe(
      1,
    );
    expect((await job(failed))!.status).toBe("FAILED");
    const replay = await post("operations/recovery", request_).expect(
      both[0]!.status,
    );
    expect(replay.body.data).toMatchObject({
      replayed: true,
      id: both[0]!.body.data.id,
    });
    const same = command("JOB", failed, version);
    await Promise.all([
      post("operations/recovery", same),
      post("operations/recovery", same),
    ]);
    expect(
      await count(
        "FROM recovery_requests WHERE idempotency_key=$1",
        same.idempotencyKey,
      ),
    ).toBe(1);
    // The same key cannot be moved to another target.
    await post("operations/recovery", {
      ...request_,
      targetId: randomUUID(),
    }).expect(409);
    const attempt = async (type: string, id: string, v: number) =>
      (await post("operations/recovery", command(type, id, v)).expect(200)).body
        .data.resultCode;
    const sensitive = await queue("ticket.legacy", 1);
    expect(await attempt("JOB", sensitive, 1)).toBe(
      "SENSITIVE_REQUIRES_MANUAL_RUN",
    );
    const unsure = await queue("purchase.expire", 1);
    await store.rows(
      "UPDATE automation_jobs SET status='UNCERTAIN',finished_at=clock_timestamp() WHERE id=$1 RETURNING id",
      unsure,
    );
    expect(await attempt("JOB", unsure, 1)).toBe("REQUIRES_MANUAL_REVIEW");
    const event = async (status: string) =>
      (await store.one<{ id: string }>(
        `INSERT INTO provider_events(provider,external_id,transaction_ref,fingerprint,data,status,correlation_id)
 VALUES('TEST',$1,'ref',$2,'{}',$3,$4) RETURNING id`,
        randomUUID(),
        "a".repeat(64),
        status,
        randomUUID(),
      ))!.id;
    expect(await attempt("PROVIDER_EVENT", await event("PROCESSED"), 1)).toBe(
      "ALREADY_APPLIED",
    );
    const uncertain = await event("UNCERTAIN");
    expect(await attempt("PROVIDER_EVENT", uncertain, 1)).toBe(
      "CONFIRMATION_REQUIRED",
    );
    await post(
      "operations/recovery",
      command("PROVIDER_EVENT", uncertain, 1, { confirmNotDelivered: true }),
    ).expect(201);
    expect(await attempt("PROVIDER_EVENT", uncertain, 1)).toBe(
      "NOT_RECOVERABLE_STATE",
    );
    await post(
      "operations/recovery",
      command("PROVIDER_EVENT", randomUUID(), 1),
    ).expect(404);
    const history = (await get("operations/recovery", auditor).expect(200)).body
      .data.items;
    expect(history.length).toBeGreaterThanOrEqual(8);
    await get("operations/recovery/" + history[0].id, auditor).expect(200);
    expect(
      await count("FROM audit_logs WHERE resource_type='recovery_request'"),
    ).toBe(history.length);
    const telegram = testTelegram(async () => ({
      outcome: "SENT",
      externalId: "3",
    }));
    expect(await enqueue(store, telegram)).toBeGreaterThanOrEqual(2);
    await expect(
      down({ context: store.db.getQueryInterface() }),
    ).rejects.toThrow(/history/);
  });

  it("survives real worker and scheduler process termination", async () => {
    await quiesce();
    const code = "delivery.recover";
    await enable(code);
    // Killed right after claiming.
    const claimed = await queue(code);
    const first = await startChild(store, "claim", schema, code);
    await first.kill();
    expect((await job(claimed))!.status).toBe("RUNNING");
    // The lease is not reassigned while it is still valid.
    expect(await recover(store)).toEqual([]);
    await expire(claimed);
    expect(await recover(store)).toMatchObject([{ status: "RETRY" }]);
    await ready(claimed);
    await new Worker(store, { codes: [code] }).once();
    expect(await job(claimed)).toMatchObject({
      status: "COMPLETED",
      attempts: 2,
    });
    // Killed inside an open business transaction: nothing is left behind.
    const open = await queue(code);
    const during = await startChild(store, "during", schema, code);
    await during.kill();
    expect(
      await count("FROM automation_incidents WHERE reference='crash-during'"),
    ).toBe(0);
    await expire(open);
    await recover(store);
    await ready(open);
    await new Worker(store, { codes: [code] }).once();
    expect((await job(open))!.status).toBe("COMPLETED");
  }, 60000);

  it("detects a killed worker and keeps the plan of a killed scheduler", async () => {
    await quiesce();
    const code = "delivery.recover";
    await enable(code);
    const id = await queue(code);
    const worker = await startChild(store, "worker", schema, code);
    await worker.kill();
    expect(await checkPeers(store, "worker")).toBe(false);
    await store.rows(
      "UPDATE automation_processes SET heartbeat_at=clock_timestamp()-interval '5 minutes' WHERE name='crash-worker' RETURNING name",
    );
    expect(await checkPeers(store, "worker")).toBe(true);
    expect(await checkPeers(store, "worker")).toBe(true);
    expect(
      await store.one(
        "SELECT severity,occurrences FROM automation_incidents WHERE kind='WORKER_UNAVAILABLE'",
      ),
    ).toEqual({ severity: "CRITICAL", occurrences: 1 });
    await expire(id);
    await recover(store);

    await quiesce();
    await store.rows(
      "UPDATE automation_definitions SET enabled=false RETURNING code",
    );
    await store.rows("DELETE FROM automation_runs RETURNING id");
    await store.rows(
      "UPDATE automation_definitions SET enabled=true,next_run_at=clock_timestamp()-interval '1 minute' WHERE code='raffle.close' RETURNING code",
    );
    const child = await startChild(store, "scheduler", schema, "raffle.close");
    await child.kill();
    // A restarted scheduler finds the stored plan and adds nothing.
    const restarted = new Scheduler(store, { pollMs: 50 });
    const running = restarted.run();
    await new Promise((resolve) => setTimeout(resolve, 300));
    await restarted.stop();
    await running;
    expect(
      await count(
        "FROM automation_jobs WHERE definition_code='raffle.close' AND origin='SCHEDULER' AND status='PENDING'",
      ),
    ).toBe(1);
  }, 60000);

  it("keeps an interrupted Telegram send visible and recoverable only by review", async () => {
    await clearAlerts();
    await report("interrupted");
    const telegram = testTelegram(async () => ({
      outcome: "SENT",
      externalId: "4",
    }));
    await enqueue(store, telegram);
    const child = await startChild(store, "alert", schema);
    await child.kill();
    const row = async () =>
      (await store.one<{ id: string; status: string; version: number }>(
        "SELECT id,status,version FROM alert_deliveries",
      ))!;
    expect((await row()).status).toBe("SENDING");
    await store.rows(
      "UPDATE alert_deliveries SET lease_until=clock_timestamp()-interval '1 second' RETURNING id",
    );
    await later();
    expect(await dispatchAlerts(store, telegram)).toBe(0);
    const lost = await row();
    expect(lost.status).toBe("UNCERTAIN");
    const blocked = await post(
      "operations/recovery",
      command("ALERT", lost.id, lost.version),
    ).expect(200);
    expect(blocked.body.data.resultCode).toBe("CONFIRMATION_REQUIRED");
    await post(
      "operations/recovery",
      command("ALERT", lost.id, lost.version, { confirmNotDelivered: true }),
    ).expect(201);
    expect(await dispatchAlerts(store, telegram)).toBe(1);
    expect((await row()).status).toBe("SENT");
    const detail = (await get("operations/alerts/" + lost.id).expect(200)).body
      .data;
    expect(detail.history.map((h: { outcome: string }) => h.outcome)).toEqual([
      "UNCERTAIN",
      "SENT",
    ]);
  }, 60000);
});
