import type { Store } from "../identity/store.js";
import { AuditService, type Trace } from "../audit/audit.service.js";
export const incidentKinds = [
  "PURCHASE_WITHOUT_PARTICIPATION",
  "CAPACITY_MISMATCH",
  "LEGACY_PENDING",
  "DOMAIN_EVENT_STALLED",
  "JOB_ABANDONED",
  "NOTIFICATION_UNCERTAIN",
  "MEDIA_UNAVAILABLE",
  "AUTOMATION_DELAYED",
  "FINANCIAL_CASE_OPEN",
  "AUTOMATION_FAILED",
  "AUTOMATION_UNCERTAIN",
  "WORKER_UNAVAILABLE",
  "SCHEDULER_UNAVAILABLE",
  "PROVIDER_OUTAGE",
  "RECONCILIATION_UNCERTAIN",
] as const;
export type IncidentKind = (typeof incidentKinds)[number];
export const severities = ["INFO", "WARNING", "ERROR", "CRITICAL"] as const;
export type Severity = (typeof severities)[number];
export const rank = (s: Severity) => severities.indexOf(s);
export type Links = {
  automation?: string;
  provider?: string;
  correlation?: string;
};
// Technical detail keeps counters and internal identifiers only.
const sanitize = (detail: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(detail).filter(
      ([, v]) =>
        typeof v === "number" ||
        typeof v === "boolean" ||
        (typeof v === "string" && /^[A-Za-z0-9_.:-]{1,80}$/.test(v)),
    ),
  );
export function history(
  tx: Store,
  id: string,
  action: string,
  severity: Severity,
  actor: string | null = null,
  note: string | null = null,
) {
  return tx.rows(
    "INSERT INTO incident_events(incident_id,action,severity,actor_id,note) VALUES($1,$2,$3,$4,$5) RETURNING id",
    id,
    action,
    severity,
    actor,
    note,
  );
}
// Deduplicated by fingerprint (kind and reference). A recurrence reopens a
// resolved incident; an acknowledged one stays acknowledged.
export async function raise(
  tx: Store,
  trace: Trace,
  kind: IncidentKind,
  reference: string,
  severity: Severity,
  detail: Record<string, unknown> = {},
  links: Links = {},
) {
  if (!tx.transaction) throw Error("Incident requires transaction");
  const key = reference.slice(0, 120);
  const data = JSON.stringify(sanitize(detail));
  const created = await tx.one<{ id: string }>(
    `INSERT INTO automation_incidents(kind,reference,severity,detail,automation_code,provider,correlation_id,notify)
 VALUES($1,$2,$3,$4,$5,$6,$7,'OPENED') ON CONFLICT(kind,reference) DO NOTHING RETURNING id`,
    kind,
    key,
    severity,
    data,
    links.automation ?? null,
    links.provider ?? null,
    links.correlation ?? null,
  );
  let id = created?.id;
  if (id) await history(tx, id, "OPENED", severity);
  else {
    const prior = (await tx.one<{
      id: string;
      status: string;
      severity: Severity;
      notify: string | null;
    }>(
      "SELECT id,status,severity,notify FROM automation_incidents WHERE kind=$1 AND reference=$2 FOR UPDATE",
      kind,
      key,
    ))!;
    id = prior.id;
    const reopened = prior.status === "RESOLVED";
    const escalated = rank(severity) > rank(prior.severity);
    const next = reopened || escalated ? severity : prior.severity;
    const notify = reopened
      ? "REOPENED"
      : escalated
        ? "ESCALATED"
        : (prior.notify ?? (prior.status === "OPEN" ? "RECURRED" : null));
    await tx.rows(
      `UPDATE automation_incidents SET last_seen_at=clock_timestamp(),occurrences=occurrences+1,severity=$2,detail=$3,
 correlation_id=coalesce($4,correlation_id),notify=$5,version=version+1,
 status=CASE WHEN status='RESOLVED' THEN 'OPEN' ELSE status END,
 acknowledged_at=CASE WHEN status='RESOLVED' THEN NULL ELSE acknowledged_at END,
 acknowledged_by=CASE WHEN status='RESOLVED' THEN NULL ELSE acknowledged_by END,
 resolved_at=NULL,resolved_by=NULL,resolution_note=NULL WHERE id=$1 RETURNING id`,
      id,
      next,
      data,
      links.correlation ?? null,
      notify,
    );
    if (reopened) await history(tx, id, "REOPENED", next);
    else if (escalated) await history(tx, id, "SEVERITY_RAISED", next);
  }
  await AuditService.record(tx, trace, {
    resource: "automation_incident",
    action: created
      ? "automation_incident.created"
      : "automation_incident.updated",
    id,
  });
  return id;
}
// Raises only when no unresolved incident exists, so periodic monitoring does
// not inflate the occurrence counter.
export async function raiseOnce(
  store: Store,
  trace: Trace,
  kind: IncidentKind,
  reference: string,
  severity: Severity,
  links: Links = {},
) {
  return store.atomic(async (tx) => {
    await tx.rows(
      "SELECT pg_advisory_xact_lock(20261225,hashtext($1))",
      kind + reference,
    );
    const active = await tx.one<{ id: string }>(
      "SELECT id FROM automation_incidents WHERE kind=$1 AND reference=$2 AND status<>'RESOLVED'",
      kind,
      reference,
    );
    if (!active) await raise(tx, trace, kind, reference, severity, {}, links);
    // Still failing and nobody took it: remind once a day.
    else
      await tx.rows(
        `UPDATE automation_incidents SET notify='RECURRED',last_seen_at=clock_timestamp() WHERE id=$1 AND status='OPEN'
 AND notify IS NULL AND last_alert_at<clock_timestamp()-interval '24 hours' RETURNING id`,
        active.id,
      );
  });
}
// A definitive or uncertain job outcome. Three sightings make it critical.
export async function raiseJob(
  tx: Store,
  trace: Trace,
  code: string,
  outcome: "FAILED" | "UNCERTAIN",
  jobId: string,
) {
  const kind =
    outcome === "FAILED" ? "AUTOMATION_FAILED" : "AUTOMATION_UNCERTAIN";
  // Outcomes since the last resolution, not over the whole life of the code.
  const recent = await tx.one<{ n: number }>(
    `SELECT count(*)::int n FROM automation_jobs WHERE definition_code=$2 AND status=$3 AND finished_at>coalesce(
 (SELECT max(e.created_at) FROM incident_events e JOIN automation_incidents i ON i.id=e.incident_id
 WHERE i.kind=$1 AND i.reference=$2 AND e.action='RESOLVED'),'-infinity')`,
    kind,
    code,
    outcome,
  );
  return raise(
    tx,
    trace,
    kind,
    code,
    (recent?.n ?? 0) >= 3 ? "CRITICAL" : "ERROR",
    { job: jobId },
    { automation: code, correlation: jobId },
  );
}
type Finding = {
  kind: IncidentKind;
  reference: string;
  severity: Severity;
  detail: Record<string, unknown>;
};
// Read only detection. Financial inconsistencies are never corrected here.
export async function detect(store: Store, limit: number): Promise<Finding[]> {
  const found: Finding[] = [];
  const add = (
    kind: IncidentKind,
    reference: string,
    severity: Severity,
    detail: Record<string, unknown>,
  ) => found.push({ kind, reference, severity, detail });
  for (const row of await store.rows<{ id: string; event_id: string }>(
    `SELECT p.id,p.event_id FROM purchases p JOIN raffle_events e ON e.id=p.event_id WHERE p.status='CONFIRMED'
 AND (NOT EXISTS(SELECT FROM payment_approvals a WHERE a.purchase_id=p.id)
 OR CASE WHEN e.ticket_mode='LEGACY' THEN NOT EXISTS(SELECT FROM ticket_entitlements h WHERE h.purchase_id=p.id)
 ELSE (SELECT count(*) FROM raffle_tickets t WHERE t.purchase_id=p.id AND t.status='ASSIGNED')<>p.units END)
 ORDER BY p.updated_at DESC,p.id LIMIT $1`,
    limit,
  ))
    add("PURCHASE_WITHOUT_PARTICIPATION", row.id, "CRITICAL", {
      eventId: row.event_id,
    });
  for (const row of await store.rows<{
    event_id: string;
    capacity: number;
    reserved: number;
    committed: number;
    tickets: number;
  }>(
    `SELECT e.id event_id,e.capacity,
 coalesce(sum(p.units) FILTER(WHERE p.status<>'CONFIRMED' AND r.committed_at IS NULL),0)::int reserved,
 coalesce(sum(p.units) FILTER(WHERE p.status='CONFIRMED' OR r.committed_at IS NOT NULL),0)::int committed,
 (SELECT count(*)::int FROM raffle_tickets t WHERE t.event_id=e.id AND t.status='ASSIGNED') tickets
 FROM raffle_events e LEFT JOIN purchase_reservations r ON r.event_id=e.id AND r.released_at IS NULL
 LEFT JOIN purchases p ON p.id=r.purchase_id WHERE e.archived_at IS NULL GROUP BY e.id,e.capacity
 HAVING coalesce(sum(p.units) FILTER(WHERE p.status<>'CONFIRMED' AND r.committed_at IS NULL),0)
 +coalesce(sum(p.units) FILTER(WHERE p.status='CONFIRMED' OR r.committed_at IS NOT NULL),0)>e.capacity
 OR (SELECT count(*)::int FROM raffle_tickets t WHERE t.event_id=e.id AND t.status='ASSIGNED')>e.capacity
 ORDER BY e.id LIMIT $1`,
    limit,
  ))
    add("CAPACITY_MISMATCH", row.event_id, "CRITICAL", {
      capacity: row.capacity,
      reserved: row.reserved,
      committed: row.committed,
      tickets: row.tickets,
    });
  for (const row of await store.rows<{
    purchase_id: string;
    pending: number;
  }>(
    `SELECT h.purchase_id,(h.units-h.emitted) pending FROM ticket_entitlements h
 WHERE h.issued_at IS NULL AND h.units>h.emitted ORDER BY h.created_at,h.purchase_id LIMIT $1`,
    limit,
  ))
    add("LEGACY_PENDING", row.purchase_id, "WARNING", { pending: row.pending });
  for (const row of await store.rows<{ id: string; age: number }>(
    `SELECT id,floor(extract(epoch FROM clock_timestamp()-created_at)/60)::int age FROM domain_events
 WHERE status='PENDING' AND created_at<clock_timestamp()-interval '30 minutes' ORDER BY created_at,id LIMIT $1`,
    limit,
  ))
    add("DOMAIN_EVENT_STALLED", row.id, "ERROR", { minutes: row.age });
  for (const row of await store.rows<{ id: string; attempts: number }>(
    `SELECT id,attempts FROM notification_deliveries WHERE status='UNCERTAIN' ORDER BY created_at DESC,id LIMIT $1`,
    limit,
  ))
    add("NOTIFICATION_UNCERTAIN", row.id, "WARNING", {
      attempts: row.attempts,
    });
  for (const row of await store.rows<{ id: string; status: string }>(
    `SELECT id,status FROM payment_reconciliation_cases WHERE status<>'RESOLVED' ORDER BY detected_at,id LIMIT $1`,
    limit,
  ))
    add("FINANCIAL_CASE_OPEN", row.id, "ERROR", { caseStatus: row.status });
  for (const row of await store.rows<{ id: string }>(
    `SELECT id FROM reconciliation_results WHERE outcome IN ('UNCERTAIN','PROVIDER_UNAVAILABLE') ORDER BY updated_at DESC,id LIMIT $1`,
    limit,
  ))
    add("RECONCILIATION_UNCERTAIN", row.id, "ERROR", {});
  for (const row of await store.rows<{ id: string }>(
    `SELECT id FROM media_assets WHERE status='failed' AND cleaned_at IS NULL
 AND EXISTS(SELECT FROM media_references WHERE media_id=media_assets.id) ORDER BY updated_at DESC,id LIMIT $1`,
    limit,
  ))
    add("MEDIA_UNAVAILABLE", row.id, "WARNING", {});
  for (const row of await store.rows<{ id: string; code: string }>(
    `SELECT id,definition_code code FROM automation_jobs WHERE last_outcome='ABANDONED' AND status IN ('RETRY','FAILED') AND updated_at>clock_timestamp()-interval '24 hours'
 ORDER BY updated_at DESC,id LIMIT $1`,
    limit,
  ))
    add("JOB_ABANDONED", row.id, "WARNING", { code: row.code });
  for (const row of await store.rows<{ code: string; late: number }>(
    `SELECT code,floor(extract(epoch FROM clock_timestamp()-next_run_at)/greatest(1,frequency_seconds))::int late
 FROM automation_definitions WHERE enabled AND paused_at IS NULL AND NOT manual_only
 AND next_run_at<clock_timestamp()-make_interval(secs=>frequency_seconds*5) ORDER BY next_run_at LIMIT $1`,
    limit,
  ))
    add("AUTOMATION_DELAYED", row.code, "WARNING", { periods: row.late });
  return found;
}
