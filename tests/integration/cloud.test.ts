import { existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sequelize } from "sequelize";
import { assertTestTarget, readConfig } from "../../src/config/env.js";
import { connect } from "../../src/database/connection.js";
import {
  knownMigrations,
  migrate,
  pendingMigrations,
  runner,
} from "../../src/database/migrator.js";
import { throttle } from "../../src/modules/identity/throttle.js";
import { Store } from "../../src/modules/identity/store.js";

describe.skipIf(!existsSync(".env.test"))("MP18 cloud readiness", () => {
  let db: Sequelize;
  beforeAll(async () => {
    const config = { ...readConfig(), DB_POOL_MAX: 5 };
    assertTestTarget(config);
    db = connect(config);
    const schema = "mp18_" + randomUUID().replaceAll("-", "");
    db.addHook("afterConnect", async (conn) => {
      await (conn as { query: (sql: string) => Promise<unknown> }).query(
        "SET search_path TO " + schema,
      );
    });
    await db.query("CREATE SCHEMA " + schema);
  });
  afterAll(async () => {
    await db?.close();
  });
  it("migrates once, detects a missing schema and reverses cleanly", async () => {
    const all = knownMigrations();
    expect(await pendingMigrations(db)).toEqual(all);
    const [first, second] = await Promise.allSettled([
      migrate(db),
      migrate(db),
    ]);
    const done = [first, second].filter((r) => r.status === "fulfilled");
    expect(done.length).toBeGreaterThanOrEqual(1);
    expect(done.flatMap((r) => r.value)).toEqual(all);
    expect(await pendingMigrations(db)).toEqual([]);
    expect(await migrate(db)).toEqual([]);
    await db.query('DELETE FROM "SequelizeMeta" WHERE name=$1', {
      bind: [all[3]],
    });
    await expect(migrate(db)).rejects.toThrow("gap");
    await db.query('INSERT INTO "SequelizeMeta" VALUES($1)', {
      bind: [all[3]],
    });
    // Synthetic disposable schema only: prove every step is reversible empty.
    const umzug = runner(db, "migrations");
    expect(await umzug.down({ to: 0 })).toHaveLength(all.length);
    expect(await migrate(db)).toEqual(all);
  }, 60000);
  it("throttles an account without letting strangers lock out its owner", async () => {
    const store = new Store(db);
    const email = "owner@example.test";
    const attempt = (ip: string) => throttle(store, "admin", email, ip);
    await (
      await attempt("198.51.100.1")
    )();
    const parallel = await Promise.allSettled(
      Array.from({ length: 14 }, () => attempt("203.0.113.1")),
    );
    expect(parallel.filter((r) => r.status === "fulfilled")).toHaveLength(10);
    for (let i = 0; i < 10; i++) await attempt("203.0.113.2");
    await expect(attempt("203.0.113.3")).rejects.toMatchObject({
      status: 429,
    });
    await expect(attempt("198.51.100.1")).resolves.toBeTypeOf("function");
    await expect(
      throttle(store, "customer", email, "203.0.113.3"),
    ).resolves.toBeTypeOf("function");
  }, 30000);
});
