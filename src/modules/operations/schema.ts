import { z } from "zod";
import { pagination } from "../audit/audit.service.js";
import { reason } from "../automation/schema.js";
export const targetTypes = [
  "JOB",
  "NOTIFICATION",
  "ALERT",
  "PROVIDER_EVENT",
] as const;
export type TargetType = (typeof targetTypes)[number];
export const incidentCommand = z.strictObject({
  version: z.int().positive(),
  reason,
});
export const target = z.strictObject({
  targetType: z.enum(targetTypes),
  targetId: z.uuid(),
});
export const recoveryCommand = z.strictObject({
  targetType: z.enum(targetTypes),
  targetId: z.uuid(),
  version: z.int().positive(),
  reason,
  idempotencyKey: z.uuid(),
  // Explicit manual review before anything that could be duplicated.
  confirmNotDelivered: z.literal(true).optional(),
});
export const alertQuery = z.strictObject({
  ...pagination,
  status: z
    .enum([
      "PENDING",
      "SENDING",
      "TEMPORARY",
      "PERMANENT",
      "UNCERTAIN",
      "SENT",
      "EXPIRED",
    ])
    .optional(),
  incidentId: z.uuid().optional(),
});
export const recoveryQuery = z.strictObject({
  ...pagination,
  status: z.enum(["COMPLETED", "REJECTED"]).optional(),
  targetType: z.enum(targetTypes).optional(),
  targetId: z.uuid().optional(),
});
