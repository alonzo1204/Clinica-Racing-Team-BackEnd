import { isTestConnection } from "../../database/connection.js";
import type { Store } from "../identity/store.js";
import { rank, type Severity } from "../automation/incidents.js";
import type { SendResult, Telegram } from "./telegram.js";
const NAMESPACE = 20261226;
export const COOLDOWN_SECONDS = 3600;
// Persistent findings are detected again every hour: remind once a day.
export const REMINDER_SECONDS = 86400;
// Telegram guidance: about one message per second and 20 per minute per chat.
export const PER_MINUTE = 20;
type Incident = {
  id: string;
  kind: string;
  severity: Severity;
  notify: string;
  occurrences: number;
  automation_code: string | null;
  provider: string | null;
  version: number;
  cooling: boolean;
};
// Fixed templates built from codes and internal identifiers only.
const template = (event: string, i: Incident) =>
  [
    `[CRT][${i.severity}] ${i.kind}`,
    `Evento: ${event}`,
    `Incidente: ${i.id}`,
    i.automation_code ? `Automatizacion: ${i.automation_code}` : "",
    i.provider ? `Proveedor: ${i.provider}` : "",
    `Ocurrencias: ${i.occurrences}`,
  ]
    .filter(Boolean)
    .join("\n");
// Turns pending notifications into one durable delivery per allowed chat.
export async function enqueue(store: Store, telegram: Telegram, limit = 20) {
  return store.atomic(async (tx) => {
    const incidents = await tx.rows<Incident>(
      `SELECT id,kind,severity,notify,occurrences,automation_code,provider,version,
 coalesce(last_alert_at>clock_timestamp()-make_interval(secs=>$3),false) cooling
 FROM automation_incidents WHERE notify IS NOT NULL
 AND NOT (notify='REOPENED' AND severity<>'CRITICAL' AND coalesce(last_alert_at>clock_timestamp()-make_interval(secs=>$2),false))
 ORDER BY array_position(ARRAY['CRITICAL','ERROR','WARNING','INFO'],severity),last_seen_at,id LIMIT $1 FOR UPDATE SKIP LOCKED`,
      limit,
      COOLDOWN_SECONDS,
      REMINDER_SECONDS,
    );
    let queued = 0;
    for (const i of incidents) {
      // A reopening inside the cooldown is deferred by the query above, never lost.
      const flapping = i.cooling && i.notify === "RECURRED";
      // A disabled channel discards the request so enabling it never floods.
      const send =
        telegram.enabled &&
        !flapping &&
        rank(i.severity) >= rank(telegram.minSeverity);
      if (send)
        for (const chat of telegram.chats)
          queued += (
            await tx.rows(
              `INSERT INTO alert_deliveries(incident_id,chat_id,event,severity,body,dedup_key)
 VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(dedup_key) DO NOTHING RETURNING id`,
              i.id,
              chat,
              i.notify,
              i.severity,
              template(i.notify, i),
              `incident:${i.id}:${i.version}:${chat}`,
            )
          ).length;
      await tx.rows(
        `UPDATE automation_incidents SET notify=NULL,last_alert_at=CASE WHEN $2 THEN clock_timestamp() ELSE last_alert_at END
 WHERE id=$1 RETURNING id`,
        i.id,
        send && i.notify !== "RESOLVED",
      );
    }
    const recoveries = await tx.rows<{
      id: string;
      target_type: string;
      status: string;
      result_code: string;
    }>(
      `SELECT id,target_type,status,result_code FROM recovery_requests WHERE NOT alerted
 ORDER BY created_at,id LIMIT $1 FOR UPDATE SKIP LOCKED`,
      limit,
    );
    for (const r of recoveries) {
      if (
        telegram.enabled &&
        r.status === "COMPLETED" &&
        r.target_type !== "ALERT"
      )
        for (const chat of telegram.chats)
          queued += (
            await tx.rows(
              `INSERT INTO alert_deliveries(recovery_id,chat_id,event,severity,body,dedup_key)
 VALUES($1,$2,'RECOVERY','INFO',$3,$4) ON CONFLICT(dedup_key) DO NOTHING RETURNING id`,
              r.id,
              chat,
              `[CRT][INFO] Recuperacion ${r.target_type}\nResultado: ${r.result_code}\nSolicitud: ${r.id}`,
              `recovery:${r.id}:${chat}`,
            )
          ).length;
      await tx.rows(
        "UPDATE recovery_requests SET alerted=true WHERE id=$1 RETURNING id",
        r.id,
      );
    }
    return queued;
  });
}
// A send interrupted by a crash may or may not have arrived.
export async function sweep(store: Store) {
  return store.atomic(async (tx) => {
    const rows = await tx.rows<{ id: string }>(
      `UPDATE alert_deliveries SET status='UNCERTAIN',lease_until=NULL,next_attempt_at=NULL,error_code='INTERRUPTED',version=version+1
 WHERE id IN (SELECT id FROM alert_deliveries WHERE status='SENDING' AND lease_until<=clock_timestamp() FOR UPDATE SKIP LOCKED)
 RETURNING id`,
    );
    if (rows.length)
      await tx.rows(
        `UPDATE alert_attempts SET finished_at=clock_timestamp(),outcome='UNCERTAIN',error_code='INTERRUPTED'
 WHERE delivery_id=ANY($1::uuid[]) AND finished_at IS NULL RETURNING delivery_id`,
        rows.map((r) => r.id),
      );
    await tx.rows(
      `UPDATE alert_deliveries SET status='EXPIRED',next_attempt_at=NULL,version=version+1
 WHERE status IN ('PENDING','TEMPORARY') AND created_at<clock_timestamp()-interval '24 hours'
 AND next_attempt_at<=clock_timestamp() RETURNING id`,
    );
    return rows.length;
  });
}
type Delivery = {
  id: string;
  chat_id: string;
  body: string;
  attempts: number;
};
async function claim(store: Store, chats: readonly string[]) {
  return store.atomic(async (tx) => {
    // Serializes the rate accounting of concurrent senders.
    await tx.rows(
      "SELECT pg_advisory_xact_lock($1,hashtext(current_schema()))",
      NAMESPACE,
    );
    const row = await tx.one<Delivery>(
      `SELECT d.id,d.chat_id,d.body,d.attempts FROM alert_deliveries d
 WHERE d.status IN ('PENDING','TEMPORARY') AND d.next_attempt_at<=clock_timestamp() AND d.attempts<d.max_attempts
 AND d.chat_id=ANY($1::text[])
 AND (SELECT count(*) FROM alert_attempts a WHERE a.chat_id=d.chat_id AND a.started_at>clock_timestamp()-interval '1 minute')<$2
 AND NOT EXISTS(SELECT FROM alert_attempts a WHERE a.chat_id=d.chat_id AND a.started_at>clock_timestamp()-interval '1 second')
 ORDER BY array_position(ARRAY['CRITICAL','ERROR','WARNING','INFO'],d.severity),d.next_attempt_at,d.created_at,d.id LIMIT 1 FOR UPDATE SKIP LOCKED`,
      [...chats],
      PER_MINUTE,
    );
    if (!row) return;
    await tx.rows(
      `UPDATE alert_deliveries SET status='SENDING',attempts=attempts+1,next_attempt_at=NULL,
 lease_until=clock_timestamp()+interval '1 minute',version=version+1 WHERE id=$1 RETURNING id`,
      row.id,
    );
    await tx.rows(
      "INSERT INTO alert_attempts(delivery_id,ordinal,chat_id) VALUES($1,$2,$3) RETURNING delivery_id",
      row.id,
      row.attempts + 1,
      row.chat_id,
    );
    return row;
  });
}
async function finish(store: Store, d: Delivery, r: SendResult) {
  await store.atomic(async (tx) => {
    const wait =
      r.outcome === "TEMPORARY"
        ? (r.retryAfter ?? Math.min(3600, 60 * 2 ** d.attempts))
        : null;
    // Only the attempt that still owns the send may close it.
    const changed = await tx.one<{ exhausted: boolean }>(
      `UPDATE alert_deliveries SET status=CASE WHEN $2='TEMPORARY' AND attempts>=max_attempts THEN 'PERMANENT' ELSE $2 END,
 lease_until=NULL,error_code=$3,external_id=$4,version=version+1,
 sent_at=CASE WHEN $2='SENT' THEN clock_timestamp() END,
 next_attempt_at=CASE WHEN $2='TEMPORARY' AND attempts<max_attempts THEN clock_timestamp()+make_interval(secs=>$5) END
 WHERE id=$1 AND status='SENDING' AND attempts=$6 RETURNING true AS exhausted`,
      d.id,
      r.outcome,
      r.outcome === "SENT" ? null : r.error,
      r.outcome === "SENT" ? r.externalId : null,
      wait ?? 0,
      d.attempts + 1,
    );
    if (!changed) return;
    await tx.rows(
      "UPDATE alert_attempts SET finished_at=clock_timestamp(),outcome=$3,error_code=$4 WHERE delivery_id=$1 AND ordinal=$2 RETURNING delivery_id",
      d.id,
      d.attempts + 1,
      r.outcome,
      r.outcome === "SENT" ? null : r.error,
    );
    // Flood control applies to the whole chat, not to one message.
    if (r.outcome === "TEMPORARY" && r.retryAfter)
      await tx.rows(
        `UPDATE alert_deliveries SET next_attempt_at=clock_timestamp()+make_interval(secs=>$2)
 WHERE chat_id=$1 AND status IN ('PENDING','TEMPORARY') AND next_attempt_at<clock_timestamp()+make_interval(secs=>$2) RETURNING id`,
        d.chat_id,
        r.retryAfter,
      );
  });
}
export async function dispatchAlerts(
  store: Store,
  telegram: Telegram,
  limit = 10,
) {
  await sweep(store);
  const { transport } = telegram;
  if (!telegram.enabled || !transport) return 0;
  if (process.env.NODE_ENV === "test" && !isTestConnection(store.db)) return 0;
  let sent = 0;
  while (sent < limit) {
    const delivery = await claim(store, telegram.chats);
    if (!delivery) break;
    sent++;
    let result: SendResult;
    try {
      result = await transport(
        delivery.chat_id,
        delivery.body,
        AbortSignal.timeout(5000),
      );
    } catch {
      result = { outcome: "UNCERTAIN", error: "NO_RESPONSE" };
    }
    await finish(store, delivery, result);
  }
  return sent;
}
