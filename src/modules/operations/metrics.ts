import type { Store } from "../identity/store.js";
// Bounded, indexed reads. Every timestamp is timestamptz and leaves as UTC.
export async function metrics(store: Store) {
  const definitions = await store.one(
    `SELECT count(*)::int registered,count(*) FILTER(WHERE enabled)::int enabled,
 count(*) FILTER(WHERE NOT enabled)::int disabled,count(*) FILTER(WHERE paused_at IS NOT NULL)::int paused,
 min(next_run_at) FILTER(WHERE enabled AND paused_at IS NULL AND NOT manual_only) AS "nextScheduledAt"
 FROM automation_definitions`,
  );
  const queue = await store.one(
    `SELECT count(*) FILTER(WHERE status='PENDING')::int pending,count(*) FILTER(WHERE status='RETRY')::int retrying,
 count(*) FILTER(WHERE status='RUNNING')::int running,
 count(*) FILTER(WHERE status='RUNNING' AND lease_until<=clock_timestamp())::int AS "expiredLeases",
 greatest(0,floor(extract(epoch FROM clock_timestamp()-min(run_after) FILTER(WHERE status IN ('PENDING','RETRY') AND run_after<=clock_timestamp()))))::int AS "oldestReadySeconds"
 FROM automation_jobs WHERE status IN ('PENDING','RETRY','RUNNING')`,
  );
  const last24Hours = await store.one(
    `SELECT count(*) FILTER(WHERE status='COMPLETED')::int completed,count(*) FILTER(WHERE status='FAILED')::int failed,
 count(*) FILTER(WHERE status='CANCELLED')::int cancelled,count(*) FILTER(WHERE status='UNCERTAIN')::int uncertain,
 coalesce(sum(greatest(attempts-1,0)),0)::int retries
 FROM automation_jobs WHERE finished_at>clock_timestamp()-interval '24 hours'`,
  );
  const duration = await store.one(
    `SELECT count(*)::int runs,round(avg(ms))::int AS "averageMs",
 round(percentile_cont(0.95) WITHIN GROUP(ORDER BY ms))::int AS "p95Ms",round(max(ms))::int AS "maxMs"
 FROM (SELECT extract(epoch FROM finished_at-started_at)*1000 ms FROM automation_runs
 WHERE started_at>clock_timestamp()-interval '24 hours' AND finished_at IS NOT NULL ORDER BY started_at DESC LIMIT 5000) r`,
  );
  const automations = await store.rows(
    `SELECT d.code,d.enabled,d.next_run_at AS "nextRunAt",
 (SELECT finished_at FROM automation_jobs j WHERE j.definition_code=d.code AND j.status='COMPLETED' ORDER BY j.definition_code,j.status,j.finished_at DESC LIMIT 1) AS "lastSuccessAt",
 (SELECT finished_at FROM automation_jobs j WHERE j.definition_code=d.code AND j.status='FAILED' ORDER BY j.definition_code,j.status,j.finished_at DESC LIMIT 1) AS "lastFailureAt"
 FROM automation_definitions d ORDER BY d.priority,d.code`,
  );
  const uncertain = await store.one(
    `SELECT (SELECT count(*)::int FROM automation_jobs WHERE status='UNCERTAIN') jobs,
 (SELECT count(*)::int FROM notification_deliveries WHERE status='UNCERTAIN') notifications,
 (SELECT count(*)::int FROM alert_deliveries WHERE status='UNCERTAIN') alerts,
 (SELECT count(*)::int FROM provider_events WHERE status='UNCERTAIN') AS "providerEvents"`,
  );
  return {
    generatedAt: new Date().toISOString(),
    definitions,
    queue,
    last24Hours,
    duration,
    automations,
    uncertain,
  };
}
export function processes(store: Store) {
  return store.rows(
    `SELECT name,kind,started_at AS "startedAt",heartbeat_at AS "heartbeatAt",stopped_at AS "stoppedAt",
 CASE WHEN stopped_at IS NOT NULL THEN 'STOPPED' WHEN heartbeat_at<clock_timestamp()-interval '60 seconds' THEN 'STALE' ELSE 'LIVE' END state
 FROM automation_processes ORDER BY heartbeat_at DESC,name LIMIT 100`,
  );
}
export async function overview(store: Store) {
  const incidents = await store.rows(
    `SELECT severity,status,count(*)::int total FROM automation_incidents WHERE status<>'RESOLVED'
 GROUP BY severity,status ORDER BY severity,status`,
  );
  return {
    ...(await metrics(store)),
    incidents,
    processes: await processes(store),
  };
}
