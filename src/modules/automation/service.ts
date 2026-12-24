import { randomUUID } from "node:crypto";
import type { z } from "zod";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../shared/errors/http.js";
import { AuditService } from "../audit/audit.service.js";
import { authorize } from "../identity/accounts.js";
import type { Actor } from "../identity/sessions.js";
import type { Store } from "../identity/store.js";
import { handlers } from "./handlers.js";
import type { Definition } from "./repository.js";
import {
  configuration,
  incidentQuery,
  jobCommand,
  jobQuery,
  pauseCommand,
  runCommand,
  type Configuration,
} from "./schema.js";
type Command = "configure" | "pause" | "resume" | "run" | "retry" | "cancel";
const columns: Record<string, string> = {
  enabled: "enabled",
  frequencySeconds: "frequency_seconds",
  batchSize: "batch_size",
  concurrency: "concurrency",
  maxAttempts: "max_attempts",
  timeoutSeconds: "timeout_seconds",
  priority: "priority",
  nextRunAt: "next_run_at",
};
function dto(d: Definition) {
  return {
    code: d.code,
    description: d.description,
    enabled: d.enabled,
    sensitive: d.sensitive,
    manualOnly: d.manual_only,
    pausedAt: d.paused_at,
    frequencySeconds: d.frequency_seconds,
    batchSize: d.batch_size,
    concurrency: d.concurrency,
    maxAttempts: d.max_attempts,
    timeoutSeconds: d.timeout_seconds,
    priority: d.priority,
    nextRunAt: d.next_run_at,
    version: d.version,
  };
}
// Only registered handlers exist. An unknown code is never created here.
async function locked(tx: Store, code: string, version: number) {
  if (!Object.hasOwn(handlers, code)) throw new NotFoundError();
  const row = await tx.one<Definition>(
    "SELECT * FROM automation_definitions WHERE code=$1 FOR NO KEY UPDATE",
    code,
  );
  if (!row) throw new NotFoundError();
  if (row.version !== version) throw new ConflictError();
  return row;
}
// The free text justification lives in its own log. Audit references that entry.
async function record(
  tx: Store,
  actor: Actor,
  requestId: string,
  code: string,
  command: Command,
  reason: string,
  jobId?: string,
) {
  const row = await tx.one<{ id: string }>(
    "INSERT INTO automation_commands(definition_code,job_id,actor_id,command,reason) VALUES($1,$2,$3,$4,$5) RETURNING id",
    code,
    jobId ?? null,
    actor.admin,
    command,
    reason,
  );
  await AuditService.record(
    tx,
    { actor: actor.admin, requestId },
    {
      resource: "automation_command",
      action: "automation_command.created",
      id: row!.id,
    },
  );
  return row!.id;
}
// Typed configuration. Bounds come from the schema and from the database.
export async function configure(
  store: Store,
  actor: Actor,
  requestId: string,
  code: string,
  input: unknown,
) {
  const v: Configuration = configuration.parse(input);
  return store.atomic(async (tx) => {
    await authorize(tx, actor, "automation.manage", true);
    const row = await locked(tx, code, v.version);
    const { version, reason, confirmSensitive, ...changes } = v;
    void version;
    if (
      (row.sensitive || row.manual_only) &&
      changes.enabled === true &&
      !confirmSensitive
    )
      throw new ForbiddenError();
    const keys = Object.keys(changes);
    const saved = await tx.one<Definition>(
      `UPDATE automation_definitions SET ${keys
        .map((k, i) => columns[k] + "=$" + (i + 2))
        .join(
          ",",
        )},version=version+1,updated_at=clock_timestamp() WHERE code=$1 RETURNING *`,
      code,
      ...keys.map((k) => (changes as Record<string, unknown>)[k] ?? null),
    );
    await record(tx, actor, requestId, code, "configure", reason);
    return dto(saved!);
  });
}
// A paused definition neither plans nor executes work.
export async function pause(
  store: Store,
  actor: Actor,
  requestId: string,
  code: string,
  input: unknown,
  resume: boolean,
) {
  const v = pauseCommand.parse(input);
  return store.atomic(async (tx) => {
    await authorize(tx, actor, "automation.manage", true);
    const row = await locked(tx, code, v.version);
    if (!!row.paused_at !== resume) throw new ConflictError();
    const saved = await tx.one<Definition>(
      `UPDATE automation_definitions SET paused_at=$2,paused_by=$3,version=version+1,updated_at=clock_timestamp()
 WHERE code=$1 RETURNING *`,
      code,
      resume ? null : new Date(),
      resume ? null : actor.admin,
    );
    await record(
      tx,
      actor,
      requestId,
      code,
      resume ? "resume" : "pause",
      v.reason,
    );
    return dto(saved!);
  });
}
// A manual request becomes an ordinary persisted job. No code or SQL is accepted.
export async function requestRun(
  store: Store,
  actor: Actor,
  requestId: string,
  code: string,
  input: unknown,
) {
  const v = runCommand.parse(input);
  return store.atomic(async (tx) => {
    await authorize(tx, actor, "automation.manage", true);
    const row = await locked(tx, code, v.version);
    if (row.sensitive && !v.payload?.authorization) throw new ForbiddenError();
    if (row.paused_at || !row.enabled) throw new ConflictError();
    const job = await tx.one<{ id: string; status: string }>(
      `INSERT INTO automation_jobs(definition_code,dedup_key,origin,priority,max_attempts,timeout_seconds,batch_size,payload,requested_by)
 SELECT code,$1||':manual:'||$2,'MANUAL',priority,CASE WHEN sensitive THEN 1 ELSE max_attempts END,timeout_seconds,batch_size,$3,$4
 FROM automation_definitions WHERE code=$1 ON CONFLICT DO NOTHING RETURNING id,status`,
      code,
      randomUUID(),
      JSON.stringify(v.payload ?? {}),
      actor.admin,
    );
    if (!job) throw new ConflictError();
    await AuditService.record(
      tx,
      { actor: actor.admin, requestId },
      {
        resource: "automation_job",
        action: "automation_job.created",
        id: job.id,
      },
    );
    await record(tx, actor, requestId, code, "run", v.reason, job.id);
    return { id: job.id, status: job.status, code };
  });
}
async function lockDefinitionOfJob(tx: Store, id: string) {
  const row = await tx.one<Definition>(
    "SELECT d.* FROM automation_definitions d JOIN automation_jobs j ON j.definition_code=d.code WHERE j.id=$1 FOR NO KEY UPDATE OF d",
    id,
  );
  if (!row) throw new NotFoundError();
  return row;
}
// An authorized retry clones the request. Sealed history is never rewritten and
// an uncertain external effect is never replayed automatically.
export async function retryJob(
  store: Store,
  actor: Actor,
  requestId: string,
  id: string,
  input: unknown,
) {
  const v = jobCommand.parse(input);
  return store.atomic(async (tx) => {
    await authorize(tx, actor, "automation.manage", true);
    return cloneJob(tx, actor, requestId, id, v.version, v.reason);
  });
}
// Shared with audited recovery, which adds its own idempotency and record.
export async function cloneJob(
  tx: Store,
  actor: Actor,
  requestId: string,
  id: string,
  version: number,
  reason: string,
) {
  const definition = await lockDefinitionOfJob(tx, id);
  // Sensitive work needs a new explicit authorization through a manual run.
  if (definition.sensitive) throw new ForbiddenError();
  if (definition.paused_at || !definition.enabled) throw new ConflictError();
  if (await tx.one("SELECT id FROM automation_jobs WHERE retry_of=$1", id))
    throw new ConflictError();
  const row = await tx.one<{
    status: string;
    version: number;
    definition_code: string;
  }>(
    "SELECT status,version,definition_code FROM automation_jobs WHERE id=$1 FOR UPDATE",
    id,
  );
  if (!row) throw new NotFoundError();
  if (row.version !== version || !["FAILED", "CANCELLED"].includes(row.status))
    throw new ConflictError();
  const job = await tx.one<{ id: string }>(
    `INSERT INTO automation_jobs(definition_code,dedup_key,origin,priority,max_attempts,timeout_seconds,batch_size,payload,requested_by,retry_of)
 SELECT j.definition_code,j.definition_code||':retry:'||$2,'RETRY',j.priority,j.max_attempts,j.timeout_seconds,j.batch_size,j.payload,$3,j.id
 FROM automation_jobs j WHERE j.id=$1 ON CONFLICT DO NOTHING RETURNING id`,
    id,
    randomUUID(),
    actor.admin,
  );
  if (!job) throw new ConflictError();
  await AuditService.record(
    tx,
    { actor: actor.admin, requestId },
    {
      resource: "automation_job",
      action: "automation_job.created",
      id: job.id,
    },
  );
  await record(
    tx,
    actor,
    requestId,
    row.definition_code,
    "retry",
    reason,
    job.id,
  );
  return { id: job.id, retryOf: id, code: row.definition_code };
}
// Cancellation is immediate while queued and cooperative while running.
export async function cancelJob(
  store: Store,
  actor: Actor,
  requestId: string,
  id: string,
  input: unknown,
) {
  const v = jobCommand.parse(input);
  return store.atomic(async (tx) => {
    await authorize(tx, actor, "automation.manage", true);
    await lockDefinitionOfJob(tx, id);
    const row = await tx.one<{
      status: string;
      version: number;
      definition_code: string;
    }>(
      "SELECT status,version,definition_code FROM automation_jobs WHERE id=$1 FOR UPDATE",
      id,
    );
    if (!row) throw new NotFoundError();
    if (row.version !== v.version) throw new ConflictError();
    const queued = ["PENDING", "RETRY"].includes(row.status);
    if (!queued && row.status !== "RUNNING") throw new ConflictError();
    const saved = await tx.one<{ status: string; version: number }>(
      queued
        ? `UPDATE automation_jobs SET status='CANCELLED',finished_at=clock_timestamp(),last_outcome='CANCELLED',
 cancel_requested_at=clock_timestamp(),cancel_requested_by=$2,version=version+1,updated_at=clock_timestamp()
 WHERE id=$1 AND status IN ('PENDING','RETRY') RETURNING status,version`
        : `UPDATE automation_jobs SET cancel_requested_at=clock_timestamp(),cancel_requested_by=$2,
 version=version+1,updated_at=clock_timestamp() WHERE id=$1 AND status='RUNNING' RETURNING status,version`,
      id,
      actor.admin,
    );
    if (!saved) throw new ConflictError();
    await AuditService.record(
      tx,
      { actor: actor.admin, requestId },
      {
        resource: "automation_job",
        action: "automation_job.updated",
        id,
      },
    );
    await record(
      tx,
      actor,
      requestId,
      row.definition_code,
      "cancel",
      v.reason,
      id,
    );
    return { id, status: saved.status, version: saved.version };
  });
}
const jobFields = `j.id,j.definition_code AS "code",j.origin,j.status,j.priority,j.attempts,j.max_attempts AS "maxAttempts",
 j.run_after AS "runAfter",j.scheduled_for AS "scheduledFor",j.lease_until AS "leaseUntil",j.heartbeat_at AS "heartbeatAt",
 j.cancel_requested_at AS "cancelRequestedAt",j.last_outcome AS "lastOutcome",j.last_error AS "lastError",
 j.created_at AS "createdAt",j.finished_at AS "finishedAt",j.version`;
export function listJobs(
  store: Store,
  q: z.infer<typeof jobQuery>,
  failures = false,
) {
  return store.rows(
    `SELECT ${jobFields} FROM automation_jobs j
 WHERE ($1::text IS NULL OR j.definition_code=$1) AND ($2::text IS NULL OR j.status=$2)
 AND ($3::text IS NULL OR j.origin=$3) AND (NOT $4::boolean OR j.status IN ('FAILED','UNCERTAIN'))
 ORDER BY j.created_at DESC,j.id LIMIT $5 OFFSET $6`,
    q.code ?? null,
    q.status ?? null,
    q.origin ?? null,
    failures,
    q.pageSize,
    (q.page - 1) * q.pageSize,
  );
}
export async function jobDetail(store: Store, id: string) {
  const row = await store.one(
    `SELECT ${jobFields},j.payload,j.retry_of AS "retryOf",
 coalesce((SELECT jsonb_agg(jsonb_build_object('ordinal',r.ordinal,'worker',r.worker,'startedAt',r.started_at,
 'finishedAt',r.finished_at,'outcome',r.outcome,'effects',r.effects) ORDER BY r.ordinal) FROM automation_runs r WHERE r.job_id=j.id),'[]') history
 FROM automation_jobs j WHERE j.id=$1`,
    id,
  );
  if (!row) throw new NotFoundError();
  return row;
}
export function upcoming(store: Store) {
  return store.rows(
    `SELECT d.code,d.description,d.enabled,d.paused_at AS "pausedAt",d.next_run_at AS "nextRunAt",
 d.frequency_seconds AS "frequencySeconds",
 (SELECT count(*)::int FROM automation_jobs j WHERE j.definition_code=d.code AND j.status IN ('PENDING','RETRY','RUNNING')) AS "active"
 FROM automation_definitions d ORDER BY d.enabled DESC,d.next_run_at,d.code`,
  );
}
export async function listDefinitions(store: Store) {
  const rows = await store.rows<Definition>(
    "SELECT * FROM automation_definitions ORDER BY priority,code",
  );
  return rows.map(dto);
}
export const incidentFields = `id,kind,reference,fingerprint,severity,status,detail,occurrences,
 automation_code AS "automationCode",provider,correlation_id AS "correlationId",
 first_seen_at AS "firstSeenAt",last_seen_at AS "lastSeenAt",acknowledged_at AS "acknowledgedAt",
 acknowledged_by AS "acknowledgedBy",resolved_at AS "resolvedAt",resolved_by AS "resolvedBy",
 resolution_note AS "resolutionNote",last_alert_at AS "lastAlertAt",version`;
export function listIncidents(store: Store, q: z.infer<typeof incidentQuery>) {
  return store.rows(
    `SELECT ${incidentFields}
 FROM automation_incidents WHERE ($1::text IS NULL OR kind=$1) AND ($2::text IS NULL OR status=$2)
 AND ($3::text IS NULL OR severity=$3) ORDER BY last_seen_at DESC,id LIMIT $4 OFFSET $5`,
    q.kind ?? null,
    q.status ?? null,
    q.severity ?? null,
    q.pageSize,
    (q.page - 1) * q.pageSize,
  );
}
export function listCommands(store: Store, code: string, limit = 50) {
  return store.rows(
    `SELECT id,definition_code AS "code",job_id AS "jobId",actor_id AS "actorId",command,reason,created_at AS "createdAt"
 FROM automation_commands WHERE definition_code=$1 ORDER BY created_at DESC,id LIMIT $2`,
    code,
    limit,
  );
}
