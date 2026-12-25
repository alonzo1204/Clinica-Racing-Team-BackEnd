import { z } from "zod";
const ref = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9./_-]{1,80}$/);
export const movement = z.strictObject({
  externalId: ref,
  reference: ref.toUpperCase(),
  destination: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .refine((x) => !Array.from(x).some((c) => c.charCodeAt(0) < 32))
    .toUpperCase(),
  channel: z.enum(["YAPE", "PLIN", "BANK_TRANSFER", "OTHER_MANUAL"]),
  methodId: z.uuid(),
  amount: z
    .string()
    .regex(/^(0|[1-9]\d{0,21})\.\d{2}$/)
    .refine((x) => x !== "0.00"),
  currency: z.string().regex(/^[A-Z]{3}$/),
  operationAt: z.iso
    .datetime({ offset: true })
    .transform((x) => new Date(x).toISOString()),
  evidenceRef: ref,
});
export const decision = z.strictObject({
  movementId: z.uuid(),
  purchaseId: z.uuid(),
  attemptId: z.uuid(),
  version: z.int().positive(),
  purchaseVersion: z.int().positive(),
  movementVersion: z.int().positive(),
  idempotencyKey: z.uuid(),
  reason: z.enum(["STATEMENT_CHECKED", "PROVIDER_PORTAL_CHECKED"]),
});
export type Decision = z.infer<typeof decision>;
export const page = z.strictObject({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export const queue = page.extend({
  status: z.enum(["OPEN", "REVIEWING", "RESOLVED"]).optional(),
  movementId: z.uuid().optional(),
  purchaseId: z.uuid().optional(),
});
export const list = page.extend({
  status: z.enum(["UNMATCHED", "REVIEW", "CONSUMED", "VOIDED"]).optional(),
});
export const voiding = z.strictObject({
  version: z.int().positive(),
  reason: z.enum([
    "WRONG_AMOUNT",
    "WRONG_REFERENCE",
    "WRONG_DESTINATION",
    "WRONG_DATE",
    "DUPLICATE_ENTRY",
    "NOT_IN_STATEMENT",
  ]),
  note: z
    .string()
    .trim()
    .min(10)
    .max(200)
    .regex(/^[^<>@]+$/),
});
export const resolution = z.strictObject({
  version: z.int().positive(),
  action: z.enum([
    "CLAIM",
    "DISMISS_DUPLICATE",
    "ESCALATED_FOR_REFUND",
    "NO_MATCH_CONFIRMED",
    // Frees a case claimed by an administrator who can no longer work on it.
    "RELEASE",
  ]),
});
