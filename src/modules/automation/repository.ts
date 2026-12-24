import { randomUUID } from "node:crypto";
import type { Store } from "../identity/store.js";
// Advisory namespace reserved for cross process automation claims.
const NAMESPACE = 20261224;
// Renewal window. The hard deadline still caps every extension.
const LEASE_SECONDS = 30;
// Retry backoff is exponential with jitter and a fixed ceiling.
const backoff =
  "clock_timestamp()+make_interval(secs=>least(900,30*(2^greatest(0,j.attempts-1))::int)+floor(random()*15)::int)";
export const states = [
  "PENDING",
  "RUNNING",
  "RETRY",
  "COMPLETED",
  "FAILED",
  "CANCELLED",
  "UNCERTAIN",
] as const;
export const outcomes = [
  "COMPLETED",
  "RETRY",
  "FAILED",
  "CANCELLED",
  "UNCERTAIN",
  "TIMEOUT",
  "ABANDONED",
] as const;
export type Outcome = (typeof outcomes)[number];
export type Definition = {
  code: string;
  description: string;
  enabled: boolean;
  sensitive: boolean;
  manual_only: boolean;
  paused_at: Date | null;
  frequency_seconds: number;
  batch_size: number;
  concurrency: number;
  max_attempts: number;
  timeout_seconds: number;
  priority: number;
  next_run_at: Date;
  version: number;
};
export type Job = {
  id: string;
  definition_code: string;
  dedup_key: string;
  origin: "SCHEDULER" | "MANUAL" | "RETRY";
  status: (typeof states)[number];
  priority: number;
  payload: Record<string, unknown>;
  attempts: number;
  max_attempts: number;
  timeout_seconds: number;
  batch_size: number;
  cancel_requested_at: Date | null;
  version: number;
};
export type Lease = { job: Job; token: string };
export class CancelRequestedError extends Error {
  constructor() {
    super("Automation cancellation requested");
  }
}
export class LeaseLostError extends Error {
  constructor() {
    super("Automation lease lost");
  }
}
const bounded = (n: number, max = 50) => {
  if (!Number.isInteger(n) || n < 1 || n > max)
    throw new RangeError("Expected 1.." + max);
  return n;
};
export function definitions(store: Store, code?: string) {
  return store.rows<Definition>(
    "SELECT * FROM automation_definitions WHERE ($1::text IS NULL OR code=$1) ORDER BY priority,code",
    code ?? null,
  );
}
// One transactional acquisition. The advisory lock makes the per definition
// concurrency limit effective across processes without blocking execution.
export async function claim(
  store: Store,
  worker: string,
  codes?: readonly string[],
): Promise<Lease | undefined> {
  return store.atomic(async (tx) => {
    const ready = await tx.rows<{ code: string; concurrency: number }>(
      `SELECT d.code,d.concurrency FROM automation_definitions d
 WHERE d.enabled AND d.paused_at IS NULL AND ($1::text[] IS NULL OR d.code=ANY($1::text[]))
 AND EXISTS(SELECT FROM automation_jobs j WHERE j.definition_code=d.code AND j.status IN ('PENDING','RETRY')
 AND j.run_after<=clock_timestamp() AND j.attempts<j.max_attempts)
 ORDER BY d.priority,d.code`,
      codes ? [...codes] : null,
    );
    for (const d of ready) {
      const guard = await tx.one<{ locked: boolean }>(
        "SELECT pg_try_advisory_xact_lock($1,hashtext($2)) AS locked",
        NAMESPACE,
        d.code,
      );
      if (!guard?.locked) continue;
      const live = await tx.one<{ concurrency: number }>(
        "SELECT concurrency FROM automation_definitions WHERE code=$1 AND enabled AND paused_at IS NULL FOR SHARE",
        d.code,
      );
      if (!live) continue;
      const busy = await tx.one<{ running: number }>(
        `SELECT count(*)::int running FROM automation_jobs WHERE definition_code=$1 AND status='RUNNING'`,
        d.code,
      );
      if ((busy?.running ?? 0) >= live.concurrency) continue;
      const token = randomUUID();
      const job = await tx.one<Job>(
        `WITH ready AS (SELECT id FROM automation_jobs WHERE definition_code=$1 AND status IN ('PENDING','RETRY')
 AND run_after<=clock_timestamp() AND attempts<max_attempts AND cancel_requested_at IS NULL
 ORDER BY priority,run_after,id LIMIT 1 FOR UPDATE SKIP LOCKED)
UPDATE automation_jobs j SET status='RUNNING',lease_token=$2,attempts=j.attempts+1,
 lease_until=clock_timestamp()+make_interval(secs=>least($3,j.timeout_seconds)),
 deadline_at=clock_timestamp()+make_interval(secs=>j.timeout_seconds),
 heartbeat_at=clock_timestamp(),version=j.version+1,updated_at=clock_timestamp()
 FROM ready WHERE j.id=ready.id RETURNING j.*`,
        d.code,
        token,
        LEASE_SECONDS,
      );
      if (!job) continue;
      await tx.rows(
        "INSERT INTO automation_runs(job_id,ordinal,lease_token,worker) VALUES($1,$2,$3,$4) RETURNING id",
        job.id,
        job.attempts,
        token,
        worker,
      );
      return { job, token };
    }
    return undefined;
  });
}
// Renewal and cooperative cancellation share one round trip.
export async function heartbeat(store: Store, lease: Lease) {
  const row = await store.one<{ cancel_requested_at: Date | null }>(
    `UPDATE automation_jobs SET heartbeat_at=clock_timestamp(),
 lease_until=least(clock_timestamp()+make_interval(secs=>least($3,timeout_seconds)),deadline_at),updated_at=clock_timestamp()
 WHERE id=$1 AND lease_token=$2 AND status='RUNNING' AND lease_until>clock_timestamp() RETURNING cancel_requested_at`,
    lease.job.id,
    lease.token,
    LEASE_SECONDS,
  );
  if (!row) return "LOST" as const;
  return row.cancel_requested_at ? ("CANCEL" as const) : ("LIVE" as const);
}
// Business writes must be fenced too. Locking the job row inside the business
// transaction keeps the recovery sweep from reclaiming it mid commit.
export async function fence(tx: Store, lease: Lease) {
  if (!tx.transaction) throw Error("Fence requires transaction");
  await tx.rows("SELECT set_config('statement_timeout','20000',true)");
  const row = await tx.one<{ cancel_requested_at: Date | null }>(
    `UPDATE automation_jobs SET heartbeat_at=clock_timestamp(),
 lease_until=least(clock_timestamp()+make_interval(secs=>least($3,timeout_seconds)),deadline_at)
 WHERE id=$1 AND lease_token=$2 AND status='RUNNING' AND lease_until>clock_timestamp() RETURNING cancel_requested_at`,
    lease.job.id,
    lease.token,
    LEASE_SECONDS,
  );
  if (!row) throw new LeaseLostError();
  if (row.cancel_requested_at) throw new CancelRequestedError();
}
// An attempt whose lease already expired can no longer finalize the job.
export async function settle(
  store: Store,
  lease: Lease,
  outcome: Outcome,
  error?: string,
  effects?: Record<string, number>,
  after?: (tx: Store, status: string) => Promise<void>,
) {
  return store.atomic(async (tx) => {
    const terminal =
      outcome === "COMPLETED" ||
      outcome === "UNCERTAIN" ||
      outcome === "CANCELLED" ||
      outcome === "FAILED";
    const status = terminal
      ? outcome
      : lease.job.attempts >= lease.job.max_attempts
        ? "FAILED"
        : "RETRY";
    const row = await tx.one<{ status: string }>(
      `UPDATE automation_jobs j SET status=CASE WHEN $3='RETRY' AND j.cancel_requested_at IS NOT NULL THEN 'CANCELLED' ELSE $3 END,lease_token=NULL,lease_until=NULL,deadline_at=NULL,
 run_after=CASE WHEN $3='RETRY' THEN ${backoff} ELSE j.run_after END,
 finished_at=CASE WHEN $3<>'RETRY' OR j.cancel_requested_at IS NOT NULL THEN clock_timestamp() END,
 last_outcome=$4,last_error=$5,version=j.version+1,updated_at=clock_timestamp()
 WHERE j.id=$1 AND j.lease_token=$2 AND j.status='RUNNING' AND j.lease_until>clock_timestamp() RETURNING j.status`,
      lease.job.id,
      lease.token,
      status,
      outcome,
      error ?? null,
    );
    if (!row) return undefined;
    await tx.rows(
      `UPDATE automation_runs SET finished_at=clock_timestamp(),outcome=$3,effects=$4 WHERE job_id=$1 AND lease_token=$2 AND finished_at IS NULL RETURNING id`,
      lease.job.id,
      lease.token,
      outcome,
      effects ? JSON.stringify(effects) : null,
    );
    await after?.(tx, row.status);
    return row.status;
  });
}
// Abandoned leases return to the queue or stop as definitive failures.
export async function recover(
  store: Store,
  limit = 20,
  after?: (
    tx: Store,
    job: {
      id: string;
      definition_code: string;
      status: string;
      attempts: number;
    },
  ) => Promise<void>,
) {
  return store.atomic(async (tx) => {
    const rows = await tx.rows<{
      id: string;
      definition_code: string;
      status: string;
      attempts: number;
    }>(
      `WITH expired AS (SELECT id FROM automation_jobs WHERE status='RUNNING' AND lease_until<=clock_timestamp()
 ORDER BY lease_until,id LIMIT $1 FOR UPDATE SKIP LOCKED)
UPDATE automation_jobs j SET status=CASE WHEN j.cancel_requested_at IS NOT NULL THEN 'CANCELLED' WHEN j.attempts>=j.max_attempts THEN 'FAILED' ELSE 'RETRY' END,
 lease_token=NULL,lease_until=NULL,deadline_at=NULL,run_after=${backoff},
 finished_at=CASE WHEN j.attempts>=j.max_attempts OR j.cancel_requested_at IS NOT NULL THEN clock_timestamp() END,
 last_outcome='ABANDONED',last_error='LEASE_EXPIRED',version=j.version+1,updated_at=clock_timestamp()
 FROM expired WHERE j.id=expired.id RETURNING j.id,j.definition_code,j.status,j.attempts`,
      bounded(limit),
    );
    if (rows.length)
      await tx.rows(
        `UPDATE automation_runs SET finished_at=clock_timestamp(),outcome='ABANDONED' WHERE job_id=ANY($1::uuid[]) AND finished_at IS NULL RETURNING id`,
        rows.map((r) => r.id),
      );
    // Incidents commit with the recovery, so a crash cannot lose them.
    for (const row of rows) await after?.(tx, row);
    return rows;
  });
}
// Scheduled work is generated from the stored plan, never from memory timers.
export async function schedule(store: Store) {
  return store.atomic(async (tx) => {
    const due = await tx.rows<{ code: string; next_run_at: Date }>(
      `SELECT code,next_run_at FROM automation_definitions
 WHERE enabled AND paused_at IS NULL AND NOT manual_only AND next_run_at<=clock_timestamp()
 ORDER BY priority,code FOR NO KEY UPDATE SKIP LOCKED`,
    );
    let created = 0,
      skipped = 0;
    for (const d of due) {
      const row = await tx.one<{ id: string }>(
        `INSERT INTO automation_jobs(definition_code,dedup_key,origin,priority,max_attempts,timeout_seconds,batch_size,run_after,scheduled_for)
 SELECT code,code||':'||to_char($2::timestamptz AT TIME ZONE 'UTC','YYYYMMDD"T"HH24MISS'),'SCHEDULER',priority,max_attempts,timeout_seconds,batch_size,$2,$2
 FROM automation_definitions WHERE code=$1 ON CONFLICT DO NOTHING RETURNING id`,
        d.code,
        d.next_run_at,
      );
      if (row) created++;
      else skipped++;
      await tx.rows(
        `UPDATE automation_definitions SET next_run_at=next_run_at+make_interval(secs=>frequency_seconds*
 greatest(1,ceil(extract(epoch FROM clock_timestamp()-next_run_at)/frequency_seconds)::int)),updated_at=clock_timestamp()
 WHERE code=$1 RETURNING next_run_at`,
        d.code,
      );
    }
    return { created, skipped };
  });
}
