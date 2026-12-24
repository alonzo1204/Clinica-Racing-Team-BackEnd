import { randomUUID } from "node:crypto";
import { isTestConnection } from "../../database/connection.js";
import { ConflictError } from "../../shared/errors/http.js";
import {
  CancelRequestedError,
  LeaseLostError,
} from "../automation/repository.js";
import { digest } from "../identity/secrets.js";
import type { Store } from "../identity/store.js";
import { decide } from "./service.js";
type Outcome =
  | "VERIFIED_MATCH"
  | "REVIEW_REQUIRED"
  | "NO_MATCH"
  | "AMBIGUOUS"
  | "DUPLICATE"
  | "INVALID"
  | "PROVIDER_UNAVAILABLE"
  | "UNCERTAIN";
type Movement = {
  id: string;
  source: string;
  version: number;
  reference: string;
  channel: string;
  destination: string;
  amount: string;
  currency: string;
};
type Candidate = {
  id: string;
  version: number;
  status: string;
  purchase_id: string;
  purchase_version: number;
  ocr: string | null;
  ocr_amount: string | null;
  ocr_reference: string | null;
  ocr_currency: string | null;
  duplicate_evidence: boolean | null;
  similar_evidence: boolean | null;
};
const outcomes: Record<string, Outcome> = {
  MATCHED: "VERIFIED_MATCH",
  UNMATCHED: "NO_MATCH",
  DUPLICATE: "DUPLICATE",
  AMBIGUOUS: "AMBIGUOUS",
};
async function save(
  store: Store,
  movement: string,
  outcome: Outcome,
  explanation: object,
  c?: Candidate,
) {
  await store.atomic(async (tx) => {
    // Lock referenced rows in the order approval uses them: purchase, attempt,
    // movement. Foreign key checks would otherwise take them in reverse.
    if (c) {
      await tx.rows(
        "SELECT id FROM purchases WHERE id=$1 FOR KEY SHARE",
        c.purchase_id,
      );
      await tx.rows(
        "SELECT id FROM payment_attempts WHERE id=$1 FOR KEY SHARE",
        c.id,
      );
    }
    await tx.rows(
      `INSERT INTO reconciliation_results(movement_id,attempt_id,purchase_id,outcome,explanation)
 VALUES($1,$2,$3,$4,$5) ON CONFLICT(movement_id,attempt_id) DO UPDATE SET outcome=EXCLUDED.outcome,
 explanation=EXCLUDED.explanation,updated_at=clock_timestamp() WHERE reconciliation_results.outcome<>'VERIFIED_MATCH' RETURNING id`,
      movement,
      c?.id ?? null,
      c?.purchase_id ?? null,
      outcome,
      JSON.stringify(explanation),
    );
  });
}
// OCR can only add doubt: it blocks automation and never enables it.
function doubts(c: Candidate, m: Movement) {
  const found: string[] = [];
  if (!c.ocr) found.push("EVIDENCE_NOT_CHECKED");
  if (c.ocr === "FAILED" || c.ocr === "UNREADABLE" || c.ocr === "INVALID")
    found.push("EVIDENCE_UNREADABLE");
  if (c.ocr === "CONFLICTING") found.push("OCR_CONFLICTING_FIELDS");
  if (c.ocr_currency && c.ocr_currency !== m.currency)
    found.push("OCR_CURRENCY_DIFFERS");
  if (c.ocr_amount && c.ocr_amount !== m.amount)
    found.push("OCR_AMOUNT_DIFFERS");
  if (c.ocr_reference && c.ocr_reference !== m.reference)
    found.push("OCR_REFERENCE_DIFFERS");
  if (c.duplicate_evidence) found.push("DUPLICATE_EVIDENCE");
  if (c.similar_evidence) found.push("SIMILAR_EVIDENCE");
  return found;
}
// Approval always goes through the MP-11 transaction. Only an authenticated
// provider feed may approve; manual movements just receive suggestions.
export async function reconcilePending(
  store: Store,
  limit: number,
  signal: AbortSignal,
) {
  // Restores the explanation if a crash happened right after an approval.
  const lost = await store.rows<Candidate & { movement_id: string }>(
    `SELECT v.movement_id,v.attempt_id id,v.purchase_id FROM payment_approvals v WHERE v.mode='AUTOMATIC'
 AND NOT EXISTS(SELECT FROM reconciliation_results r WHERE r.movement_id=v.movement_id AND r.attempt_id=v.attempt_id AND r.outcome='VERIFIED_MATCH')
 ORDER BY v.movement_id LIMIT $1`,
    limit,
  );
  for (const each of lost)
    await save(
      store,
      each.movement_id,
      "VERIFIED_MATCH",
      { classification: "MATCHED", recovered: true },
      each,
    );
  const rows = await store.rows<Movement>(
    `SELECT m.id,m.source,m.version,m.reference,m.channel,m.destination,m.amount::text,m.currency FROM payment_movements m
 LEFT JOIN LATERAL (SELECT max(updated_at) seen FROM reconciliation_results r WHERE r.movement_id=m.id) r ON true
 WHERE m.status='UNMATCHED' ORDER BY r.seen NULLS FIRST,m.received_at,m.id LIMIT $1`,
    limit,
  );
  let approved = 0,
    review = 0,
    unmatched = 0;
  // One failing movement neither stops the batch nor stays at its head.
  for (const m of rows) {
    signal.throwIfAborted();
    try {
      await one(m);
    } catch (e) {
      if (
        signal.aborted ||
        e instanceof LeaseLostError ||
        e instanceof CancelRequestedError
      )
        throw e;
      await save(store, m.id, "UNCERTAIN", { reason: "PROCESSING_ERROR" });
    }
  }
  return { approved, review, unmatched };
  async function one(m: Movement) {
    const candidates = await store.rows<Candidate>(
      `SELECT a.id,a.version,a.status,p.id purchase_id,p.version purchase_version,x.status ocr,
 x.fields->'amount'->>'value' ocr_amount,x.fields->'reference'->>'value' ocr_reference,x.fields->'currency'->>'value' ocr_currency,x.duplicate_evidence,x.similar_evidence
 FROM payment_attempts a JOIN purchases p ON p.id=a.purchase_id LEFT JOIN evidence_extractions x ON x.attempt_id=a.id
 WHERE upper(a.reference)=$1 AND a.destination_snapshot->>'type'=$2 AND upper(trim(a.destination_snapshot->>'destination'))=$3
 AND a.status<>'REJECTED' ORDER BY a.submitted_at,a.id LIMIT 5`,
      m.reference,
      m.channel,
      m.destination,
    );
    const c = candidates[0];
    if (!c) {
      // A notice may precede the customer's evidence: it is evaluated again.
      await save(store, m.id, "NO_MATCH", { reason: "NO_ATTEMPT" });
      unmatched++;
      return;
    }
    await store.atomic((tx) =>
      tx.rows(
        "DELETE FROM reconciliation_results WHERE movement_id=$1 AND attempt_id IS NULL RETURNING id",
        m.id,
      ),
    );
    if (candidates.length > 1) {
      for (const each of candidates)
        await save(
          store,
          m.id,
          "AMBIGUOUS",
          { reason: "SHARED_REFERENCE" },
          each,
        );
      review++;
      return;
    }
    const notes = doubts(c, m);
    const automatic = m.source === "TEST_FEED" && isTestConnection(store.db);
    if (notes.length || !automatic) {
      await save(
        store,
        m.id,
        "REVIEW_REQUIRED",
        { notes, source: m.source, ocr: c.ocr },
        c,
      );
      review++;
      return;
    }
    const key = digest([m.id, c.id, c.version, c.purchase_version].join(":"));
    const idempotencyKey = [8, 4, 4, 4, 12]
      .reduce<[string[], number]>(
        ([parts, at], n) => [[...parts, key.slice(at, at + n)], at + n],
        [[], 0],
      )[0]
      .join("-");
    let classification: string | undefined;
    try {
      const result = (await decide(
        store,
        { source: "TEST_FEED", authenticated: true, enabled: true },
        randomUUID(),
        {
          movementId: m.id,
          purchaseId: c.purchase_id,
          attemptId: c.id,
          version: c.version,
          purchaseVersion: c.purchase_version,
          movementVersion: m.version,
          idempotencyKey,
          reason: "PROVIDER_PORTAL_CHECKED",
        },
      )) as { classification: string };
      classification = result.classification;
    } catch (e) {
      // Someone else changed the order first. The next cycle reads it again.
      if (e instanceof ConflictError) return;
      throw e;
    }
    const outcome = outcomes[classification!] ?? "REVIEW_REQUIRED";
    await save(store, m.id, outcome, { classification, ocr: c.ocr }, c);
    if (outcome === "VERIFIED_MATCH") approved++;
    else review++;
  }
}
