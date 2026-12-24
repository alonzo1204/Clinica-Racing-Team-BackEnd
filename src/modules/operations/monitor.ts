import { randomUUID } from "node:crypto";
import type { Store } from "../identity/store.js";
import { raiseOnce } from "../automation/incidents.js";
import { dispatchAlerts, enqueue } from "./alerts.js";
import { ocrHealth, telegramHealth } from "./health.js";
import type { Telegram } from "./telegram.js";
export const STALE_SECONDS = 60;
export type Kind = "worker" | "scheduler";
export async function beat(
  store: Store,
  name: string,
  kind: Kind,
  starting = false,
) {
  await store.rows(
    `INSERT INTO automation_processes(name,kind) VALUES($1,$2) ON CONFLICT(name) DO UPDATE SET
 heartbeat_at=clock_timestamp(),stopped_at=NULL,started_at=CASE WHEN $3 THEN clock_timestamp() ELSE automation_processes.started_at END RETURNING name`,
    name,
    kind,
    starting,
  );
  if (!starting) return;
  // A new process supersedes the dead ones of its kind.
  await store.rows(
    `UPDATE automation_processes SET stopped_at=clock_timestamp() WHERE kind=$1 AND name<>$2 AND stopped_at IS NULL
 AND heartbeat_at<clock_timestamp()-make_interval(secs=>$3) RETURNING name`,
    kind,
    name,
    STALE_SECONDS,
  );
  await store.rows(
    "DELETE FROM automation_processes WHERE heartbeat_at<clock_timestamp()-interval '7 days' RETURNING name",
  );
}
export async function stopped(store: Store, name: string) {
  await store.rows(
    "UPDATE automation_processes SET stopped_at=clock_timestamp() WHERE name=$1 RETURNING name",
    name,
  );
}
// A process kind is down when one died without stopping and none is alive.
export async function checkPeers(store: Store, kind: Kind) {
  const state = await store.one<{ dead: number; live: number }>(
    `SELECT count(*) FILTER(WHERE stopped_at IS NULL AND heartbeat_at<clock_timestamp()-make_interval(secs=>$2))::int dead,
 count(*) FILTER(WHERE stopped_at IS NULL AND heartbeat_at>=clock_timestamp()-make_interval(secs=>$2))::int live
 FROM automation_processes p WHERE kind=$1
 AND NOT EXISTS(SELECT FROM automation_processes n WHERE n.kind=p.kind AND n.name<>p.name AND n.started_at>p.heartbeat_at)`,
    kind,
    STALE_SECONDS,
  );
  if (!state?.dead || state.live) return false;
  await raiseOnce(
    store,
    { process: "automation.scheduler", requestId: randomUUID() },
    kind === "worker" ? "WORKER_UNAVAILABLE" : "SCHEDULER_UNAVAILABLE",
    kind,
    "CRITICAL",
  );
  return true;
}
// Disabled or unconfigured providers never raise an outage.
export async function checkProviders(
  store: Store,
  telegram: Telegram | undefined,
  ocrPath = "",
) {
  const states = [await ocrHealth(store, ocrPath)];
  if (telegram) states.push(await telegramHealth(store, telegram));
  for (const p of states)
    if (p.status === "UNAVAILABLE")
      await raiseOnce(
        store,
        { process: "automation.scheduler", requestId: randomUUID() },
        "PROVIDER_OUTAGE",
        p.name,
        "ERROR",
        { provider: p.name },
      );
}
export async function pulse(
  store: Store,
  name: string,
  kind: Kind,
  options: { telegram?: Telegram; ocrPath?: string },
) {
  await beat(store, name, kind);
  await checkPeers(store, kind === "worker" ? "scheduler" : "worker");
  await checkProviders(store, options.telegram, options.ocrPath);
  const telegram = options.telegram;
  if (!telegram) return;
  await enqueue(store, telegram);
  // A few sends per cycle keep supervision and shutdown responsive.
  await dispatchAlerts(store, telegram, 3);
}
