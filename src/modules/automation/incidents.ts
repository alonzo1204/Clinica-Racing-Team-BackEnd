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
] as const;
export type IncidentKind = (typeof incidentKinds)[number];
export type Severity = "LOW" | "MEDIUM" | "HIGH";
// Deduplicated by kind and reference. A resolved incident reopens on a new sighting.
export async function raise(
  tx: Store,
  trace: Trace,
  kind: IncidentKind,
  reference: string,
  severity: Severity,
  detail: Record<string, unknown> = {},
) {
  if (!tx.transaction) throw Error("Incident requires transaction");
  const row = await tx.one<{ id: string; occurrences: number }>(
    `INSERT INTO automation_incidents(kind,reference,severity,detail) VALUES($1,$2,$3,$4)
 ON CONFLICT(kind,reference) DO UPDATE SET last_seen_at=clock_timestamp(),occurrences=automation_incidents.occurrences+1,
 severity=CASE WHEN automation_incidents.severity='HIGH' THEN 'HIGH' ELSE EXCLUDED.severity END,detail=EXCLUDED.detail,status='OPEN',resolved_at=NULL,resolved_by=NULL,
 version=automation_incidents.version+1 RETURNING id,occurrences`,
    kind,
    reference.slice(0, 120),
    severity,
    JSON.stringify(detail),
  );
  await AuditService.record(tx, trace, {
    resource: "automation_incident",
    action:
      row!.occurrences === 1
        ? "automation_incident.created"
        : "automation_incident.updated",
    id: row!.id,
  });
  return row!.id;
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
    `SELECT p.id,p.event_id FROM purchases p WHERE p.status='CONFIRMED'
 AND NOT EXISTS(SELECT FROM participants x WHERE x.id=p.participant_id)
 ORDER BY p.updated_at DESC,p.id LIMIT $1`,
    limit,
  ))
    add("PURCHASE_WITHOUT_PARTICIPATION", row.id, "HIGH", {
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
    add("CAPACITY_MISMATCH", row.event_id, "HIGH", {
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
    add("LEGACY_PENDING", row.purchase_id, "MEDIUM", { pending: row.pending });
  for (const row of await store.rows<{ id: string; age: number }>(
    `SELECT id,floor(extract(epoch FROM clock_timestamp()-created_at)/60)::int age FROM domain_events
 WHERE status='PENDING' AND created_at<clock_timestamp()-interval '30 minutes' ORDER BY created_at,id LIMIT $1`,
    limit,
  ))
    add("DOMAIN_EVENT_STALLED", row.id, "HIGH", { minutes: row.age });
  for (const row of await store.rows<{ id: string; attempts: number }>(
    `SELECT id,attempts FROM notification_deliveries WHERE status='UNCERTAIN' ORDER BY created_at DESC,id LIMIT $1`,
    limit,
  ))
    add("NOTIFICATION_UNCERTAIN", row.id, "MEDIUM", { attempts: row.attempts });
  for (const row of await store.rows<{ id: string; status: string }>(
    `SELECT id,status FROM payment_reconciliation_cases WHERE status<>'RESOLVED' ORDER BY detected_at,id LIMIT $1`,
    limit,
  ))
    add("FINANCIAL_CASE_OPEN", row.id, "HIGH", { caseStatus: row.status });
  for (const row of await store.rows<{ id: string }>(
    `SELECT id FROM media_assets WHERE status='failed' AND cleaned_at IS NULL
 AND EXISTS(SELECT FROM media_references WHERE media_id=media_assets.id) ORDER BY updated_at DESC,id LIMIT $1`,
    limit,
  ))
    add("MEDIA_UNAVAILABLE", row.id, "MEDIUM", {});
  for (const row of await store.rows<{ id: string; code: string }>(
    `SELECT id,definition_code code FROM automation_jobs WHERE last_outcome='ABANDONED' AND status IN ('RETRY','FAILED') AND updated_at>clock_timestamp()-interval '24 hours'
 ORDER BY updated_at DESC,id LIMIT $1`,
    limit,
  ))
    add("JOB_ABANDONED", row.id, "MEDIUM", { code: row.code });
  for (const row of await store.rows<{ code: string; late: number }>(
    `SELECT code,floor(extract(epoch FROM clock_timestamp()-next_run_at)/greatest(1,frequency_seconds))::int late
 FROM automation_definitions WHERE enabled AND paused_at IS NULL AND NOT manual_only
 AND next_run_at<clock_timestamp()-make_interval(secs=>frequency_seconds*5) ORDER BY next_run_at LIMIT $1`,
    limit,
  ))
    add("AUTOMATION_DELAYED", row.code, "MEDIUM", { periods: row.late });
  return found;
}
