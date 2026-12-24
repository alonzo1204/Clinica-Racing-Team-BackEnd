import { randomUUID } from "node:crypto";
import { AuditService } from "../audit/audit.service.js";
import type { Store } from "../identity/store.js";
import type { MediaService } from "../media/media.service.js";
import { perceptualHash, type OcrEngine } from "./engine.js";
import { parse, type Extraction } from "./parse.js";
type Pending = { id: string; purchase_id: string; checksum: string };
// Extraction never changes a purchase, an attempt or a movement.
export async function extractPending(
  store: Store,
  media: MediaService,
  engine: OcrEngine | undefined,
  limit: number,
  signal: AbortSignal,
) {
  const rows = await store.rows<Pending>(
    `SELECT a.id,a.purchase_id,m.checksum FROM payment_attempts a JOIN media_assets m ON m.id=a.receipt_id
 LEFT JOIN evidence_extractions x ON x.attempt_id=a.id
 WHERE a.status IN ('SUBMITTED','UNDER_REVIEW') AND (x.id IS NULL OR (x.status='FAILED' AND x.attempts<3) OR (x.engine='none' AND $2))
 ORDER BY x.updated_at NULLS FIRST,a.submitted_at,a.id LIMIT $1`,
    limit,
    !!engine,
  );
  let completed = 0,
    review = 0;
  for (const row of rows) {
    signal.throwIfAborted();
    // Unreadable storage is retried: it may be a transient fault.
    let status: Extraction["status"] | "UNSUPPORTED" | "FAILED" = "FAILED";
    let fields: Extraction["fields"] = {};
    let file;
    let phash: string | null = null;
    try {
      file = await media.receipt(row.purchase_id, row.id, async () => true);
    } catch {
      file = undefined;
    }
    if (file)
      try {
        phash = await perceptualHash(file.data);
        if (!engine) status = "UNSUPPORTED";
        else {
          const result = parse(
            await engine.recognize(
              file.data,
              AbortSignal.any([signal, AbortSignal.timeout(30000)]),
            ),
          );
          status = result.status;
          fields = result.fields;
        }
      } catch (e) {
        if (signal.aborted) throw e;
      }
    await store.atomic(async (tx) => {
      const saved = await tx.one<{ id: string }>(
        `INSERT INTO evidence_extractions(attempt_id,checksum,engine,status,fields,duplicate_evidence,phash,similar_evidence)
 VALUES($1,$2,$3,$4,$5,EXISTS(SELECT FROM payment_attempts a JOIN media_assets m ON m.id=a.receipt_id WHERE m.checksum=$2 AND a.id<>$1 AND NOT(a.status='REJECTED' AND a.purchase_id=(SELECT purchase_id FROM payment_attempts WHERE id=$1))),$6::bit(64),
 EXISTS(SELECT FROM evidence_extractions o WHERE o.attempt_id<>$1 AND o.checksum<>$2 AND o.phash IS NOT NULL AND bit_count(o.phash # $6::bit(64))<=5))
 ON CONFLICT(attempt_id) DO UPDATE SET status=EXCLUDED.status,fields=EXCLUDED.fields,engine=EXCLUDED.engine,
 duplicate_evidence=EXCLUDED.duplicate_evidence,phash=EXCLUDED.phash,similar_evidence=EXCLUDED.similar_evidence,attempts=evidence_extractions.attempts+1,updated_at=clock_timestamp()
 WHERE evidence_extractions.status='FAILED' OR evidence_extractions.engine='none' RETURNING id`,
        row.id,
        row.checksum,
        engine?.name ?? "none",
        status,
        JSON.stringify(fields),
        phash,
      );
      if (saved)
        await AuditService.record(
          tx,
          { process: "finance.automatic", requestId: randomUUID() },
          {
            resource: "evidence_extraction",
            action: "evidence_extraction.created",
            id: saved.id,
          },
        );
    });
    if (status === "COMPLETED") completed++;
    else review++;
  }
  return { completed, review };
}
