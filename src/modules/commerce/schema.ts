import { z } from "zod";
import { pagination } from "../audit/audit.service.js";
import { id, amount, currency, identifier } from "../catalog/schema.js";
import { version } from "../workshop/schema.js";
const text = (n: number) =>
  z
    .string()
    .normalize("NFKC")
    .trim()
    .min(1)
    .max(n)
    .regex(/^[^<>]*$/)
    .refine((s) => !s.includes(String.fromCharCode(0)));
const target = id.nullable().default(null);
const instant = z.iso
  .datetime({ offset: true })
  .refine(
    (x) =>
      !x.startsWith("0000") &&
      Number.isFinite(Date.parse(x)) &&
      (!x.includes(".") || /\.\d{1,3}(Z|[+-])/.test(x)),
  )
  .transform((x) => new Date(x).toISOString());
export const promotion = z
  .strictObject({
    name: text(120),
    description: text(600).nullable().default(null),
    discountType: z.enum(["PERCENTAGE", "FIXED_AMOUNT"]),
    value: amount,
    currency: currency.nullable().default(null),
    startsAt: instant,
    endsAt: instant,
    priority: z.int().min(0).max(1000).default(0),
    productId: target,
    motorcycleId: target,
    categoryId: target,
    productBrandId: target,
    motorcycleBrandId: target,
    bannerId: target,
  })
  .refine(
    (p) =>
      [
        p.productId,
        p.motorcycleId,
        p.categoryId,
        p.productBrandId,
        p.motorcycleBrandId,
      ].filter(Boolean).length === 1 &&
      p.startsAt < p.endsAt &&
      p.value !== "0.00" &&
      (p.discountType === "PERCENTAGE"
        ? p.value.length <= 5 && !p.currency
        : !!p.currency),
  );
const word = text(48)
  .toLowerCase()
  .normalize("NFD")
  .transform((x) => x.replace(/\p{M}/gu, "").replace(/\s+/g, " "))
  .pipe(z.string().regex(/^[a-z0-9][a-z0-9 -]{1,47}$/));
export const synonym = z
  .strictObject({ term: word, replacement: word })
  .refine((x) => x.term !== x.replacement);
const weight = z.int().min(0).max(100);
export const policy = z.strictObject({
  mode: z.enum(["MANUAL", "AUTOMATIC", "HYBRID"]),
  manual: weight.default(50),
  novelty: weight.default(15),
  interest: weight.default(20),
  promotion: weight.default(15),
  limit: z.int().min(1).max(12).default(6),
});
export const schemas = { promotion, synonym, featured_policy: policy };
export type Kind = keyof typeof schemas;
export const patch = z
  .looseObject({ version })
  .refine((x) => Object.keys(x).length > 1);
export const page = z.strictObject(pagination);
export const search = page.extend({ q: text(80).refine((x) => x.length >= 2) });
export const suggestions = z.strictObject({
  q: text(80).refine((x) => x.length >= 2),
  pageSize: z.coerce.number().int().min(1).max(10).default(6),
});
export const relatedQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(12).default(6),
});
export const candidate = z
  .strictObject({
    excludeId: id.optional(),
    sku: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9._-]{0,63}$/)
      .optional(),
    brandId: id.optional(),
    name: text(150).optional(),
    identifiers: z.array(identifier).max(64).default([]),
    mediaIds: z.array(id).max(24).default([]),
  })
  .refine(
    (c) => !!c.sku || !!c.name || !!c.identifiers.length || !!c.mediaIds.length,
  );
export const event = z
  .strictObject({
    eventId: z.uuidv4(),
    type: z.enum([
      "PRODUCT_VIEW",
      "MOTORCYCLE_VIEW",
      "SERVICE_VIEW",
      "SEARCH",
      "WHATSAPP_CLICK",
      "BANNER_CLICK",
    ]),
    origin: z
      .enum(["HOME", "DETAIL", "SEARCH", "CATALOG", "OTHER"])
      .default("OTHER"),
    productId: id.optional(),
    motorcycleId: id.optional(),
    entryId: id.optional(),
  })
  .refine((e) => {
    const count = [e.productId, e.motorcycleId, e.entryId].filter(
      Boolean,
    ).length;
    if (e.type === "SEARCH") return !count;
    return (
      count === 1 &&
      (e.type === "WHATSAPP_CLICK" ||
        (e.type === "PRODUCT_VIEW"
          ? !!e.productId
          : e.type === "MOTORCYCLE_VIEW"
            ? !!e.motorcycleId
            : !!e.entryId))
    );
  });
export const period = page.extend({
  days: z.coerce.number().int().min(1).max(90).default(30),
});
