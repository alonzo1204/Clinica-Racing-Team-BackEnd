import { z } from "zod";
import { Store } from "../identity/store.js";
export const pagination = {
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};
const date = z.iso.datetime({ offset: true });
export const filters = z
  .strictObject({
    ...pagination,
    actor: z.uuid().optional(),
    action: z
      .string()
      .regex(/^[a-z.]{1,64}$/)
      .optional(),
    resource: z.enum(["settings", "media"]).optional(),
    resourceId: z.uuid().optional(),
    from: date.optional(),
    to: date.optional(),
  })
  .refine((q) => !q.from || !q.to || Date.parse(q.from) <= Date.parse(q.to));
const snapshot = z.object({
  hours: z
    .partialRecord(
      z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]),
      z.array(
        z.object({
          open: z.string().regex(/^\d\d:\d\d$/),
          close: z.string().regex(/^\d\d:\d\d$/),
        }),
      ),
    )
    .optional(),
  purpose: z
    .enum([
      "branding",
      "banner",
      "service",
      "gallery",
      "product",
      "motorcycle",
      "prize",
      "receipt",
    ])
    .optional(),
  version: z.number().int().optional(),
  logoId: z.uuid().nullable().optional(),
  faviconId: z.uuid().nullable().optional(),
  status: z.enum(["pending", "available", "failed", "archived"]).optional(),
  visibility: z.enum(["public", "private"]).optional(),
  cleaned: z.boolean().optional(),
});
export type Trace =
  | { actor: string; requestId: string }
  | { process: "media.cleanup" | "media.integrity"; requestId: string };
type Entry = {
  resource: "settings" | "media";
  id: string;
  action:
    | "settings.updated"
    | "media.pending"
    | "media.available"
    | "media.failed"
    | "media.archived"
    | "media.cleaned";
  before?: unknown;
  after?: unknown;
  reason?: "missing" | "storage" | "expired" | "archive";
  fields?: string[];
};
export class AuditService {
  static async record(tx: Store, trace: Trace, e: Entry) {
    if (!tx.transaction) throw Error("Audit requires transaction");
    const state = (v: unknown) =>
      v === undefined ? null : JSON.stringify(snapshot.parse(v));
    const fields = e.fields?.filter((k) =>
      [
        "name",
        "legalName",
        "ruc",
        "description",
        "logoId",
        "faviconId",
        "phones",
        "whatsapp",
        "whatsappMessage",
        "email",
        "address",
        "location",
        "hours",
        "social",
        "seo",
        "contact",
        "footer",
      ].includes(k),
    );
    await tx.rows(
      `INSERT INTO audit_logs(actor_id,process,action,resource_type,resource_id,before_state,after_state,reason,request_id,metadata)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      "actor" in trace ? trace.actor : null,
      "process" in trace ? trace.process : null,
      e.action,
      e.resource,
      e.id,
      state(e.before),
      state(e.after),
      e.reason ?? null,
      trace.requestId,
      JSON.stringify({ fields }),
    );
  }
  static async list(store: Store, q: z.infer<typeof filters>) {
    return store.rows(
      `SELECT * FROM audit_logs WHERE ($1::uuid IS NULL OR actor_id=$1) AND ($2::text IS NULL OR action=$2)
 AND ($3::text IS NULL OR resource_type=$3) AND ($4::uuid IS NULL OR resource_id=$4)
 AND ($5::timestamptz IS NULL OR created_at >= $5) AND ($6::timestamptz IS NULL OR created_at <= $6)
 ORDER BY created_at DESC,id DESC LIMIT $7 OFFSET $8`,
      q.actor ?? null,
      q.action ?? null,
      q.resource ?? null,
      q.resourceId ?? null,
      q.from ?? null,
      q.to ?? null,
      q.pageSize,
      (q.page - 1) * q.pageSize,
    );
  }
}
