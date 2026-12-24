import {
  ConflictError,
  NotFoundError,
  ServiceUnavailableError,
} from "../../shared/errors/http.js";
import {
  CancelRequestedError,
  LeaseLostError,
} from "../automation/repository.js";
import { AuditService } from "../audit/audit.service.js";
import { recordMovement, testFeedOnly } from "../finance/movements.js";
import { digest } from "../identity/secrets.js";
import type { Store } from "../identity/store.js";
import type { Headers, ProviderEvent, Providers } from "./provider.js";
// Persisted before the caller is acknowledged. Replays are idempotent and a
// reused identifier with different content is rejected.
export async function ingest(
  store: Store,
  providers: Providers,
  code: string,
  headers: Headers,
  raw: Buffer,
  requestId: string,
) {
  const provider = providers.get(code);
  if (!provider) throw new NotFoundError();
  const event = provider.receive(headers, raw);
  if (provider.health() !== "AVAILABLE") throw new ServiceUnavailableError();
  // No real source is approved to settle money. Accepting its notices would
  // only queue events that can never be recorded.
  await testFeedOnly(store);
  const fingerprint = digest(JSON.stringify(Object.entries(event).sort()));
  return store.atomic(async (tx) => {
    const saved = await tx.one<{ id: string }>(
      `INSERT INTO provider_events(provider,external_id,transaction_ref,fingerprint,data,correlation_id)
 VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(provider,external_id) DO NOTHING RETURNING id`,
      code,
      event.externalId,
      event.transactionId,
      fingerprint,
      JSON.stringify(event),
      requestId,
    );
    if (!saved) {
      const prior = await tx.one<{ id: string; fingerprint: string }>(
        "SELECT id,fingerprint FROM provider_events WHERE provider=$1 AND external_id=$2",
        code,
        event.externalId,
      );
      if (prior?.fingerprint !== fingerprint) throw new ConflictError();
      return { id: prior.id, duplicate: true };
    }
    await AuditService.record(
      tx,
      { process: "finance.automatic", requestId },
      {
        resource: "provider_event",
        action: "provider_event.created",
        id: saved.id,
      },
    );
    return { id: saved.id, duplicate: false };
  });
}
type Row = {
  id: string;
  provider: string;
  data: ProviderEvent;
  correlation_id: string;
  attempts: number;
};
async function close(
  store: Store,
  row: Row,
  status: "PROCESSED" | "REVIEW" | "FAILED" | "UNCERTAIN" | "PENDING",
  error: string | null,
  movementId: string | null = null,
) {
  await store.atomic(async (tx) => {
    const changed = await tx.one<{ attempts: number }>(
      `UPDATE provider_events SET status=$2,error_code=$3,movement_id=coalesce($4,movement_id),attempts=attempts+1,
 version=version+1,updated_at=clock_timestamp() WHERE id=$1 AND status='PENDING' RETURNING attempts`,
      row.id,
      status,
      error,
      movementId,
    );
    if (changed)
      await tx.rows(
        "INSERT INTO provider_event_attempts(event_id,ordinal,outcome,error_code) VALUES($1,$2,$3,$4) RETURNING event_id",
        row.id,
        changed.attempts,
        status,
        error,
      );
  });
}
// Movement creation is idempotent on the transaction identifier, so a crash
// before the event is closed only repeats the same record.
export async function processInbox(
  store: Store,
  providers: Providers,
  limit: number,
  signal: AbortSignal,
) {
  // Events of disabled providers wait without occupying the batch.
  const available = [...providers.values()]
    .filter((p) => p.health() === "AVAILABLE")
    .map((p) => p.code);
  const rows = await store.rows<Row>(
    "SELECT id,provider,data,correlation_id,attempts FROM provider_events WHERE status='PENDING' AND provider=ANY($2::text[]) ORDER BY updated_at,id LIMIT $1",
    limit,
    available,
  );
  const counts = { processed: 0, review: 0, uncertain: 0, failed: 0 };
  for (const row of rows) {
    signal.throwIfAborted();
    const provider = providers.get(row.provider);
    if (!provider) continue;
    const e = row.data;
    try {
      if (provider.lookup) {
        let found;
        try {
          found = await provider.lookup(
            e.transactionId,
            AbortSignal.any([signal, AbortSignal.timeout(5000)]),
          );
        } catch {
          // A job deadline or shutdown says nothing about the provider.
          signal.throwIfAborted();
          // Unknown external outcome: never retried without an operator.
          await close(store, row, "UNCERTAIN", "PROVIDER_UNCERTAIN");
          counts.uncertain++;
          continue;
        }
        if (found !== "CONFIRMED") {
          await close(store, row, "REVIEW", "TRANSACTION_NOT_FOUND");
          counts.review++;
          continue;
        }
      }
      // The method of the matching evidence wins; otherwise the only active one.
      let methods = await store.rows<{ id: string }>(
        `SELECT DISTINCT method_id id FROM payment_attempts WHERE upper(reference)=$1 AND destination_snapshot->>'type'=$2
 AND upper(trim(destination_snapshot->>'destination'))=$3 AND currency=$4 AND status<>'REJECTED' LIMIT 2`,
        e.reference,
        e.channel,
        e.destination,
        e.currency,
      );
      if (!methods.length)
        methods = await store.rows<{ id: string }>(
          "SELECT id FROM payment_methods WHERE kind=$1 AND currency=$2 AND upper(trim(destination))=$3 AND active LIMIT 2",
          e.channel,
          e.currency,
          e.destination,
        );
      if (methods.length !== 1) {
        await close(store, row, "REVIEW", "UNKNOWN_DESTINATION");
        counts.review++;
        continue;
      }
      // The same transaction announced again under another event identifier.
      const known = await store.one<{ id: string }>(
        "SELECT id FROM payment_movements WHERE source='TEST_FEED' AND scope=$8 AND external_id=$1 AND reference=$2 AND channel=$3 AND destination=$4 AND amount=$5 AND currency=$6 AND operation_at=$7",
        e.transactionId,
        e.reference,
        e.channel,
        e.destination,
        e.amount,
        e.currency,
        e.operationAt,
        row.provider,
      );
      if (known) {
        await close(store, row, "PROCESSED", null, known.id);
        counts.processed++;
        continue;
      }
      const movement = (await recordMovement(
        store,
        null,
        row.correlation_id,
        {
          externalId: e.transactionId,
          reference: e.reference,
          destination: e.destination,
          channel: e.channel,
          methodId: methods[0]!.id,
          amount: e.amount,
          currency: e.currency,
          operationAt: e.operationAt,
          evidenceRef: row.provider + "." + row.id,
        },
        row.provider,
      )) as { id: string };
      await close(store, row, "PROCESSED", null, movement.id);
      counts.processed++;
    } catch (error) {
      if (
        signal.aborted ||
        error instanceof LeaseLostError ||
        error instanceof CancelRequestedError
      )
        throw error;
      // The same transaction reported with different data needs a person.
      if (error instanceof ConflictError) {
        await close(store, row, "REVIEW", "CONFLICTING_TRANSACTION");
        counts.review++;
      } else {
        await close(
          store,
          row,
          row.attempts >= 2 ? "FAILED" : "PENDING",
          "PROCESSING_ERROR",
        );
        counts.failed++;
      }
    }
  }
  return counts;
}
// Transient processing failures get a bounded second round. Uncertain outcomes
// are excluded: they need an operator.
export async function recoverInbox(store: Store, limit: number) {
  return store.atomic(async (tx) => {
    const rows = await tx.rows(
      `UPDATE provider_events SET status='PENDING',version=version+1,updated_at=clock_timestamp()
 WHERE id IN (SELECT id FROM provider_events WHERE status='FAILED' AND attempts<6 ORDER BY updated_at,id LIMIT $1 FOR UPDATE SKIP LOCKED)
 RETURNING id`,
      limit,
    );
    return rows.length;
  });
}
