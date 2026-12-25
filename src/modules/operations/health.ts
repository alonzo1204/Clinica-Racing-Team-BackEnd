import { existsSync } from "node:fs";
import type { Config } from "../../config/env.js";
import type { Store } from "../identity/store.js";
import {
  defaultProviders,
  describeProviders,
  type Providers as PaymentProviders,
} from "../providers/provider.js";
import type { Providers } from "../verification/provider.js";
import { telegramFrom, type Telegram } from "./telegram.js";
export const healthStates = [
  "DISABLED",
  "NOT_CONFIGURED",
  "HEALTHY",
  "DEGRADED",
  "UNAVAILABLE",
  "UNKNOWN",
] as const;
export type Health = {
  name: string;
  status: (typeof healthStates)[number];
  reason: string | null;
};
const state = (
  name: string,
  status: Health["status"],
  reason: string | null = null,
): Health => ({ name, status, reason });
// Health comes from recorded outcomes. No probe sends a message, an OTP or a
// transaction, and no provider endpoint is assumed.
function observed(name: string, outcomes: boolean[]) {
  if (!outcomes.length) return state(name, "UNKNOWN", "NO_RECENT_ACTIVITY");
  const failures = outcomes.filter((ok) => !ok).length;
  if (!failures) return state(name, "HEALTHY");
  return outcomes.length >= 3 && failures === outcomes.length
    ? state(name, "UNAVAILABLE", "RECENT_FAILURES")
    : state(name, "DEGRADED", "RECENT_FAILURES");
}
export async function telegramHealth(store: Store, t: Telegram) {
  if (!t.enabled) return state("TELEGRAM", "DISABLED");
  if (!t.transport || !t.chats.length)
    return state("TELEGRAM", "NOT_CONFIGURED");
  return observed("TELEGRAM", await recentAlerts(store));
}
async function recentAlerts(store: Store) {
  const rows = await store.rows<{ ok: boolean }>(
    `SELECT outcome='SENT' ok FROM alert_attempts WHERE outcome IS NOT NULL AND started_at>clock_timestamp()-interval '24 hours'
 ORDER BY started_at DESC LIMIT 5`,
  );
  return rows.map((r) => r.ok);
}
export async function ocrHealth(store: Store, path: string) {
  if (!path) return state("OCR", "DISABLED");
  if (!existsSync(path)) return state("OCR", "UNAVAILABLE", "BINARY_MISSING");
  const rows = await store.rows<{ ok: boolean }>(
    `SELECT status<>'FAILED' ok FROM evidence_extractions WHERE engine<>'none' AND updated_at>clock_timestamp()-interval '24 hours'
 ORDER BY updated_at DESC LIMIT 5`,
  );
  return observed(
    "OCR",
    rows.map((r) => r.ok),
  );
}
async function mediaHealth(store: Store, c: Config) {
  if (c.NODE_ENV === "production" && !c.MEDIA_BUCKET)
    return state("MEDIA_STORAGE", "NOT_CONFIGURED");
  const row = await store.one<{ broken: number; audited: boolean }>(
    `SELECT (SELECT count(*)::int FROM media_assets a WHERE a.status='failed' AND a.cleaned_at IS NULL
 AND EXISTS(SELECT FROM media_references r WHERE r.media_id=a.id)) broken,
 EXISTS(SELECT FROM automation_jobs WHERE definition_code='media.integrity' AND status='COMPLETED'
 AND finished_at>clock_timestamp()-interval '48 hours') audited`,
  );
  if (row!.broken)
    return state("MEDIA_STORAGE", "DEGRADED", "BROKEN_REFERENCES");
  return row!.audited
    ? state("MEDIA_STORAGE", "HEALTHY")
    : state("MEDIA_STORAGE", "UNKNOWN", "NO_RECENT_AUDIT");
}
async function workerHealth(store: Store, kind: "worker" | "scheduler") {
  const name = kind === "worker" ? "AUTOMATION_WORKER" : "AUTOMATION_SCHEDULER";
  const row = await store.one<{ live: number; dead: number }>(
    `SELECT count(*) FILTER(WHERE stopped_at IS NULL AND heartbeat_at>=clock_timestamp()-interval '60 seconds')::int live,
 count(*) FILTER(WHERE stopped_at IS NULL AND heartbeat_at<clock_timestamp()-interval '60 seconds')::int dead
 FROM automation_processes p WHERE kind=$1
 AND NOT EXISTS(SELECT FROM automation_processes n WHERE n.kind=p.kind AND n.name<>p.name AND n.started_at>p.heartbeat_at)`,
    kind,
  );
  if (row!.live)
    return row!.dead
      ? state(name, "DEGRADED", "STALE_HEARTBEAT")
      : state(name, "HEALTHY");
  return row!.dead
    ? state(name, "UNAVAILABLE", "STALE_HEARTBEAT")
    : state(name, "UNKNOWN", "NOT_RUNNING");
}
// For external monitors: fails unless a scheduler and a worker are both alive.
// It needs neither process, so it still answers when both have died.
export async function checkAutomation(store: Store) {
  for (const kind of ["scheduler", "worker"] as const) {
    const { status } = await workerHealth(store, kind);
    if (status !== "HEALTHY" && status !== "DEGRADED")
      throw new Error("Automation is not running");
  }
}
export type HealthOptions = {
  config: Config;
  providers?: Providers;
  paymentProviders?: PaymentProviders;
};
export async function providerHealth(
  store: Store,
  { config, providers, paymentProviders }: HealthOptions,
): Promise<Health[]> {
  const identity = (name: string, ready: unknown) =>
    ready
      ? state(name, "UNKNOWN", "NO_HEALTH_CONTRACT")
      : state(name, "NOT_CONFIGURED");
  const telegram = telegramFrom(config);
  return [
    identity("EMAIL", providers?.EMAIL_OTP ?? providers?.EMAIL_LINK),
    config.SMS_DAILY_LIMIT === 0
      ? state("SMS_OTP", "DISABLED")
      : identity("SMS_OTP", providers?.SMS_OTP),
    await telegramHealth(store, telegram),
    await ocrHealth(store, config.OCR_TESSERACT_PATH),
    ...describeProviders(paymentProviders ?? defaultProviders).map((p) =>
      state(p.code, p.status === "DISABLED" ? "DISABLED" : "UNKNOWN", p.reason),
    ),
    await mediaHealth(store, config),
    await workerHealth(store, "worker"),
    await workerHealth(store, "scheduler"),
  ];
}
