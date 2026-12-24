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
      .regex(/^[a-z_.]{1,64}$/)
      .optional(),
    resource: z
      .enum([
        "settings",
        "media",
        "service",
        "gallery",
        "banner",
        "cms",
        "brand",
        "category",
        "product",
        "product_identifier",
        "product_attribute",
        "product_compatibility",
        "promotion",
        "raffle_event",
        "customer",
        "participant",
        "purchase",
        "purchase_policy",
        "payment_method",
        "payment_attempt",
        "raffle_prize",
        "raffle_terms_version",
        "payment_approval",
        "payment_movement",
        "purchase_access",
        "notification_delivery",
        "payment_case",
        "payment_decision",
        "provider_event",
        "evidence_extraction",
        "raffle_closing",
        "catalog_origin",
        "ticket_pool",
        "ticket_block",
        "ticket_assignment",
        "ticket_entitlement",
        "ticket_batch",
        "raffle_lifecycle",
        "synonym",
        "featured_policy",
        "motorcycle_model",
        "motorcycle_listing",
        "automation_command",
        "automation_job",
        "automation_incident",
        "recovery_request",
      ])
      .optional(),
    resourceId: z.uuid().optional(),
    from: date.optional(),
    to: date.optional(),
  })
  .refine((q) => !q.from || !q.to || Date.parse(q.from) <= Date.parse(q.to));
const editorialFields = {
  service: [
    "name",
    "summary",
    "description",
    "category",
    "benefits",
    "priceMode",
    "price",
    "whatsappMessage",
    "seo",
    "featured",
    "slug",
  ],
  gallery: [
    "title",
    "description",
    "category",
    "brand",
    "model",
    "projectDate",
    "seo",
    "featured",
    "slug",
  ],
  banner: [
    "title",
    "subtitle",
    "description",
    "cta",
    "placement",
    "priority",
    "seo",
  ],
  cms: ["key", "title", "subtitle", "description", "cta", "items", "seo"],
};
type Resource = keyof typeof editorialFields;
const workshopSnapshot = z.object({
  version: z.number().int().positive(),
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]),
  order: z.number().int(),
  priority: z.number().int(),
  featured: z.boolean(),
  publishAt: z.iso.datetime().nullable(),
  unpublishAt: z.iso.datetime().nullable(),
  images: z
    .array(
      z.object({
        mediaId: z.uuid(),
        slot: z.enum([
          "primary",
          "desktop",
          "mobile",
          "cover",
          "additional",
          "section",
          "og",
        ]),
        stage: z.enum(["BEFORE", "AFTER", "PROCESS", "RESULT"]).optional(),
      }),
    )
    .max(24),
});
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
      "raffle",
      "payment_qr",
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
  | {
      process:
        | "delivery.private"
        | "catalog.import"
        | "finance.automatic"
        | "ticket.engine"
        | "checkout.customer"
        | "checkout.guest"
        | "checkout.expiry"
        | "checkout.receipt"
        | "media.cleanup"
        | "media.integrity"
        | "automation.scheduler"
        | "automation.worker";
      requestId: string;
    };
const catalogFields = {
  provider_event: [],
  evidence_extraction: [],
  automation_command: [],
  automation_job: [],
  automation_incident: [],
  recovery_request: [],
  payment_approval: [],
  payment_movement: [],
  purchase_access: [],
  notification_delivery: [],
  payment_case: [],
  payment_decision: [],
  raffle_closing: [],
  catalog_origin: [],
  ticket_pool: [],
  ticket_block: [],
  ticket_assignment: [],
  ticket_entitlement: [],
  ticket_batch: [],
  customer: [],
  participant: [],
  purchase: [],
  payment_attempt: [],
  payment_method: [
    "name",
    "holder",
    "destination",
    "instructions",
    "type",
    "qrId",
    "position",
    "active",
    "currency",
  ],
  purchase_policy: [
    "minUnits",
    "maxUnits",
    "activeLimit",
    "expiryPolicy",
    "durationMinutes",
    "requirePhone",
    "requireDocument",
    "methodIds",
  ],
  raffle_event: [
    "name",
    "summary",
    "description",
    "code",
    "slug",
    "images",
    "seo",
    "featured",
    "streamUrl",
    "timeZone",
    "publishAt",
    "opensAt",
    "closesAt",
    "drawAt",
    "unitPrice",
    "currency",
    "capacity",
    "ticketMode",
    "numberFrom",
    "numberTo",
    "blockSize",
    "refillThreshold",
    "winnerMode",
  ],
  raffle_prize: [
    "name",
    "description",
    "deliveryConditions",
    "position",
    "referenceValue",
    "currency",
    "images",
  ],
  raffle_terms_version: ["title", "content", "publishedAt"],
  raffle_lifecycle: ["state", "published"],
  promotion: [
    "name",
    "description",
    "discountType",
    "value",
    "currency",
    "startsAt",
    "endsAt",
    "priority",
    "productId",
    "motorcycleId",
    "categoryId",
    "productBrandId",
    "motorcycleBrandId",
    "bannerId",
  ],
  synonym: ["term", "replacement"],
  featured_policy: [
    "mode",
    "manual",
    "novelty",
    "interest",
    "promotion",
    "limit",
  ],
  motorcycle_model: [
    "brandId",
    "name",
    "slug",
    "generation",
    "variant",
    "segment",
    "yearFrom",
    "yearTo",
    "active",
    "specifications",
  ],
  motorcycle_listing: [
    "modelId",
    "modelVersion",
    "title",
    "code",
    "slug",
    "modelYear",
    "manufactureYear",
    "condition",
    "mileage",
    "details",
    "priceMode",
    "price",
    "currency",
    "availability",
    "featured",
    "images",
    "publishAt",
    "unpublishAt",
    "status",
  ],
  brand: ["name", "classification", "slug", "description", "logoId", "website"],
  category: [
    "name",
    "slug",
    "description",
    "parentId",
    "order",
    "active",
    "imageId",
    "seoImageId",
    "seo",
  ],
  product: [
    "name",
    "slug",
    "sku",
    "brandId",
    "categoryId",
    "summary",
    "description",
    "price",
    "currency",
    "priceMode",
    "availability",
    "featured",
    "publishAt",
    "unpublishAt",
    "seo",
    "images",
    "identifiers",
    "attributes",
    "fitment",
    "compatibilities",
  ],
  product_attribute: [
    "attributes",
    "categoryId",
    "key",
    "name",
    "type",
    "unit",
    "options",
    "order",
    "filterable",
    "required",
  ],
  product_identifier: ["identifiers"],
  product_compatibility: ["compatibilities", "fitment"],
};
type Catalog = keyof typeof catalogFields;
function isCatalog(key: string): key is Catalog {
  return Object.hasOwn(catalogFields, key);
}
const catalogSnapshot = z
  .object({
    eventId: z.uuid(),
    currentTermsId: z.uuid().nullable(),
    contentHash: z.string().regex(/^[a-f0-9]{64}$/),
    published: z.boolean(),
    state: z.enum([
      "DRAFT",
      "SCHEDULED",
      "OPEN",
      "PAUSED",
      "SALES_CLOSED",
      "RECONCILING",
      "READY_TO_DRAW",
      "COMPLETED",
      "CANCELLED",
    ]),
    unitPrice: z.string().regex(/^\d+\.\d{2}$/),
    referenceValue: z
      .string()
      .regex(/^\d+\.\d{2}$/)
      .nullable(),
    capacity: z.int(),
    ticketMode: z.enum(["LEGACY", "INCREMENTAL_POOL"]),
    numberFrom: z.int(),
    numberTo: z.int(),
    blockSize: z.int().nullable(),
    refillThreshold: z.int().nullable(),
    winnerMode: z.enum(["EXTERNAL_RESULT", "INTERNAL_DRAW"]),
    position: z.int(),
    opensAt: z.iso.datetime(),
    closesAt: z.iso.datetime(),
    drawAt: z.iso.datetime(),
    discountType: z.enum(["PERCENTAGE", "FIXED_AMOUNT"]),
    value: z.string().regex(/^\d+\.\d{2}$/),
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    priority: z.int(),
    productId: z.uuid().nullable(),
    motorcycleId: z.uuid().nullable(),
    productBrandId: z.uuid().nullable(),
    motorcycleBrandId: z.uuid().nullable(),
    bannerId: z.uuid().nullable(),
    mode: z.enum(["MANUAL", "AUTOMATIC", "HYBRID"]),
    manual: z.int(),
    interest: z.int(),
    novelty: z.int(),
    promotion: z.int(),
    limit: z.int(),
    version: z.int(),
    count: z.int(),
    archivedAt: z.date().nullable(),
    status: z.enum([
      "DRAFT",
      "PUBLISHED",
      "ARCHIVED",
      "PENDING_PAYMENT",
      "UNDER_REVIEW",
      "PAYMENT_REJECTED",
      "EXPIRED",
      "CANCELLED",
      "CONFIRMED",
      "SUBMITTED",
      "REJECTED",
      "APPROVED",
    ]),
    units: z.int(),
    termsId: z.uuid(),
    eventVersion: z.int(),
    policyVersion: z.int(),
    purchaseId: z.uuid(),
    methodId: z.uuid(),
    minUnits: z.int(),
    maxUnits: z.int(),
    durationMinutes: z.int(),
    activeLimit: z.int(),
    requirePhone: z.boolean(),
    requireDocument: z.boolean(),
    qrId: z.uuid().nullable(),
    featured: z.boolean(),
    price: z
      .string()
      .regex(/^\d+\.\d{2}$/)
      .nullable(),
    currency: z.string().length(3).nullable(),
    availability: z.enum(["AVAILABLE", "OUT_OF_STOCK", "SOLD", "UNAVAILABLE"]),
    modelId: z.uuid(),
    modelVersion: z.int(),
    priceMode: z.enum(["FIXED", "CONSULT"]),
    condition: z.enum(["NEW", "USED"]),
    fitment: z.enum(["UNIVERSAL", "SPECIFIC", "UNSPECIFIED"]),
    brandId: z.uuid(),
    categoryId: z.uuid().nullable(),
    parentId: z.uuid().nullable(),
    logoId: z.uuid().nullable(),
    imageId: z.uuid().nullable(),
    seoImageId: z.uuid().nullable(),
    images: workshopSnapshot.shape.images,
    active: z.boolean(),
    classification: z.enum(["PRODUCT", "BOTH", "MOTORCYCLE"]),
    publishAt: z.iso.datetime().nullable(),
    unpublishAt: z.iso.datetime().nullable(),
    required: z.boolean(),
    filterable: z.boolean(),
  })
  .partial();
type Entry = {
  resource: "settings" | "media" | Resource | Catalog;
  id: string;
  action:
    | "purchase.expired"
    | "payment_movement.voided"
    | "payment_case.released"
    | "purchase.cancelled"
    | "purchase.linked"
    | "purchase_access.requested"
    | "purchase_access.revoked"
    | "payment_attempt.read"
    | "payment_attempt.rejected"
    | "payment_attempt.review"
    | "settings.updated"
    | "media.pending"
    | "media.available"
    | "media.failed"
    | "media.archived"
    | "media.cleaned"
    | `raffle_lifecycle.${"schedule" | "open" | "pause" | "resume" | "close" | "cancel" | "publish" | "unpublish" | "archive"}`
    | `${Resource | Catalog}.${"created" | "updated" | "published" | "unpublished" | "archived"}`;
  before?: unknown;
  after?: unknown;
  reason?: "missing" | "storage" | "expired" | "archive";
  fields?: string[];
};
export class AuditService {
  static async record(tx: Store, trace: Trace, e: Entry) {
    if (!tx.transaction) throw Error("Audit requires transaction");
    const catalog = isCatalog(e.resource) ? catalogFields[e.resource] : null;
    const editorial =
      !isCatalog(e.resource) &&
      e.resource !== "media" &&
      e.resource !== "settings"
        ? editorialFields[e.resource]
        : null;
    if (!e.action.startsWith(e.resource + "."))
      throw Error("Invalid audit action");
    const state = (v: unknown) =>
      v === undefined
        ? null
        : JSON.stringify(
            (catalog
              ? catalogSnapshot
              : editorial
                ? workshopSnapshot
                : snapshot
            ).parse(v),
          );
    const fields = e.fields?.filter((k) =>
      (
        catalog ??
        (editorial
          ? [...editorial, "images", "order", "publishAt", "unpublishAt"]
          : e.resource === "media"
            ? []
            : [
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
              ])
      ).includes(k),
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
