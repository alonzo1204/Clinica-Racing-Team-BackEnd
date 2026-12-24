import type { Store } from "../identity/store.js";
import type { Actor } from "../identity/sessions.js";
import { authorize } from "../identity/accounts.js";
import { AuditService } from "../audit/audit.service.js";
import { ConflictError, NotFoundError } from "../../shared/errors/http.js";
import { history, type Severity } from "../automation/incidents.js";
import { incidentFields } from "../automation/service.js";
export async function incidentDetail(store: Store, id: string) {
  const row = await store.one(
    `SELECT ${incidentFields} FROM automation_incidents WHERE id=$1`,
    id,
  );
  if (!row) throw new NotFoundError();
  return {
    ...row,
    history: await store.rows(
      `SELECT action,severity,actor_id AS "actorId",note,created_at AS "createdAt" FROM incident_events
 WHERE incident_id=$1 ORDER BY created_at DESC,id LIMIT 100`,
      id,
    ),
  };
}
// Acknowledging records ownership only. Resolution is a separate decision and
// neither erases the history.
export async function transition(
  store: Store,
  actor: Actor,
  requestId: string,
  id: string,
  to: "ACKNOWLEDGED" | "RESOLVED",
  input: { version: number; reason: string },
) {
  return store.atomic(async (tx) => {
    await authorize(tx, actor, "automation.manage", true);
    const row = await tx.one<{
      status: string;
      version: number;
      severity: Severity;
    }>(
      "SELECT status,version,severity FROM automation_incidents WHERE id=$1 FOR UPDATE",
      id,
    );
    if (!row) throw new NotFoundError();
    const allowed =
      to === "ACKNOWLEDGED" ? row.status === "OPEN" : row.status !== "RESOLVED";
    if (row.version !== input.version || !allowed) throw new ConflictError();
    const saved = await tx.one<{ version: number }>(
      to === "ACKNOWLEDGED"
        ? `UPDATE automation_incidents SET status='ACKNOWLEDGED',acknowledged_at=clock_timestamp(),acknowledged_by=$2,
 notify=CASE WHEN notify='RECURRED' THEN NULL ELSE notify END,version=version+1 WHERE id=$1 RETURNING version`
        : `UPDATE automation_incidents SET status='RESOLVED',resolved_at=clock_timestamp(),resolved_by=$2,
 resolution_note=$3,notify='RESOLVED',version=version+1 WHERE id=$1 RETURNING version`,
      id,
      actor.admin,
      ...(to === "RESOLVED" ? [input.reason] : []),
    );
    await history(tx, id, to, row.severity, actor.admin, input.reason);
    await AuditService.record(
      tx,
      { actor: actor.admin, requestId },
      {
        resource: "automation_incident",
        action: "automation_incident.updated",
        id,
      },
    );
    return { id, status: to, version: saved!.version };
  });
}
