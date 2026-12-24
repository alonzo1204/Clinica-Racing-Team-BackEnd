// Runs one automation step in a separate process so a test can terminate it for
// real. It refuses any database other than the isolated test cluster.
import { randomUUID } from "node:crypto";
import { assertTestTarget, readConfig } from "../../src/config/env.js";
import { connect } from "../../src/database/connection.js";
import { Scheduler, Worker } from "../../src/modules/automation/engine.js";
import { handlers } from "../../src/modules/automation/handlers.js";
import { raise } from "../../src/modules/automation/incidents.js";
import {
  claim,
  fence,
  settle,
} from "../../src/modules/automation/repository.js";
import { Store } from "../../src/modules/identity/store.js";
import { dispatchAlerts } from "../../src/modules/operations/alerts.js";
import { testTelegram } from "../../src/modules/operations/telegram.js";
import { clock } from "../../src/modules/raffles/repository.js";

const [mode = "", schema = "", code = "", at] = process.argv.slice(2);
const report = (message: object) => process.send!(message);
const forever = () => new Promise<never>(() => undefined);
// Never outlives its test, even if the parent dies.
setTimeout(() => process.exit(3), 30000);
process.on("disconnect", () => process.exit(4));

async function main() {
  const config = readConfig();
  assertTestTarget(config);
  if (!/^[a-z0-9_]+$/.test(schema)) throw Error("Invalid schema");
  const db = connect(config);
  db.addHook("afterConnect", async (conn) => {
    await (conn as { query: (sql: string) => Promise<unknown> }).query(
      `SET search_path TO ${schema}; SET application_name TO 'crash-${process.pid}'`,
    );
  });
  const store = new Store(db);
  if (at) clock.now = () => new Date(at);
  const context = async () => {
    const lease = await claim(store, "crash-child", [code]);
    if (!lease) throw Error("Nothing to claim");
    return {
      lease,
      ctx: {
        store,
        lease,
        requestId: randomUUID(),
        signal: new AbortController().signal,
      },
    };
  };
  if (mode === "claim") {
    const { lease } = await context();
    report({ stage: "claimed", jobId: lease.job.id });
  } else if (mode === "during") {
    const { lease } = await context();
    await store.atomic(async (tx) => {
      await fence(tx, lease);
      await raise(
        tx,
        { process: "automation.worker", requestId: randomUUID() },
        "LEGACY_PENDING",
        "crash-during",
        "INFO",
      );
      report({ stage: "inside", jobId: lease.job.id });
      await forever();
    });
  } else if (mode === "after") {
    const { lease, ctx } = await context();
    const effects = await handlers[code]!(ctx);
    report({ stage: "committed", jobId: lease.job.id, effects });
  } else if (mode === "stale") {
    const { lease, ctx } = await context();
    process.once("message", () => {
      void (async () => {
        const error = await handlers[code]!(ctx).then(
          () => "none",
          (e: Error) => e.constructor.name,
        );
        const settled = await settle(store, lease, "COMPLETED");
        report({ stage: "done", error, settled: settled ?? "LOST" });
      })();
    });
    report({ stage: "claimed", jobId: lease.job.id });
  } else if (mode === "worker") {
    handlers[code] = () => {
      report({ stage: "running" });
      return forever();
    };
    await new Worker(store, {
      name: "crash-worker",
      codes: [code],
      pulseMs: 100,
    }).run();
  } else if (mode === "scheduler") {
    const loop = new Scheduler(store, { name: "crash-scheduler", pollMs: 50 });
    void loop.run();
    for (;;) {
      const row = await store.one(
        "SELECT id FROM automation_jobs WHERE definition_code=$1",
        code,
      );
      if (row) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    report({ stage: "planned" });
  } else if (mode === "alert") {
    await dispatchAlerts(
      store,
      testTelegram(() => {
        report({ stage: "sending" });
        return forever();
      }),
    );
  } else throw Error("Unknown mode");
}
main().catch((e: Error) => {
  report({ stage: "failed", error: e.message });
  process.exit(1);
});
