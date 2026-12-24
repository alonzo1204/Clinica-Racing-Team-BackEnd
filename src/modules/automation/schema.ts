import { z } from "zod";
import { pagination } from "../audit/audit.service.js";
import { limits } from "../tickets/limits.js";
import { incidentKinds } from "./incidents.js";
import { states } from "./repository.js";
export const code = z
  .string()
  .trim()
  .regex(/^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/)
  .max(40);
export const reason = z
  .string()
  .trim()
  .min(3)
  .max(160)
  .regex(/^[^<>@]+$/);
const version = z.int().positive();
// Administrative bounds mirror the database constraints. Values outside the
// range are rejected before any write.
export const bounds = {
  frequencySeconds: { min: 60, max: 86400 },
  batchSize: { min: 1, max: 50 },
  concurrency: { min: 1, max: 4 },
  maxAttempts: { min: 1, max: 10 },
  timeoutSeconds: { min: 10, max: 900 },
  priority: { min: 1, max: 9 },
} as const;
const ranged = (key: keyof typeof bounds) =>
  z.int().min(bounds[key].min).max(bounds[key].max);
export const configuration = z
  .strictObject({
    version,
    reason,
    confirmSensitive: z.literal(true).optional(),
    enabled: z.boolean().optional(),
    frequencySeconds: ranged("frequencySeconds").optional(),
    batchSize: ranged("batchSize").optional(),
    concurrency: ranged("concurrency").optional(),
    maxAttempts: ranged("maxAttempts").optional(),
    timeoutSeconds: ranged("timeoutSeconds").optional(),
    priority: ranged("priority").optional(),
    nextRunAt: z.iso.datetime({ offset: true }).optional(),
  })
  .refine(
    (v) =>
      Object.keys(v).some(
        (k) => !["version", "reason", "confirmSensitive"].includes(k),
      ),
    { message: "Empty configuration" },
  );
export const pauseCommand = z.strictObject({ version, reason });
export const runCommand = z.strictObject({
  version,
  reason,
  payload: z
    .strictObject({
      eventId: z.uuid().optional(),
      purchaseId: z.uuid().optional(),
      batchId: z.uuid().optional(),
      quantity: z.int().min(1).max(limits.segment).optional(),
      authorization: reason.optional(),
    })
    .optional(),
});
export const jobCommand = z.strictObject({ version, reason });
export const jobQuery = z.strictObject({
  ...pagination,
  code: code.optional(),
  status: z.enum(states).optional(),
  origin: z.enum(["SCHEDULER", "MANUAL", "RETRY"]).optional(),
});
export const incidentQuery = z.strictObject({
  ...pagination,
  kind: z.enum(incidentKinds).optional(),
  status: z.enum(["OPEN", "ACKNOWLEDGED", "RESOLVED"]).optional(),
  severity: z.enum(["LOW", "MEDIUM", "HIGH"]).optional(),
});
export type Configuration = z.infer<typeof configuration>;
export type RunCommand = z.infer<typeof runCommand>;
