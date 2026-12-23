import { z } from "zod";
import { pagination } from "../audit/audit.service.js";
import { amount, currency, id } from "../catalog/schema.js";
import { slug, version } from "../workshop/schema.js";
const text = (n: number) =>
  z
    .string()
    .normalize("NFKC")
    .trim()
    .min(1)
    .max(n)
    .regex(/^[^<>]*$/)
    .refine((v) => !v.includes(String.fromCharCode(0)));
const instant = z.iso
  .datetime({ offset: true })
  .refine(
    (x) =>
      !x.startsWith("0000") &&
      Number.isFinite(Date.parse(x)) &&
      (!x.includes(".") || /\.\d{1,3}(Z|[+-])/.test(x)),
  )
  .transform((x) => new Date(x).toISOString())
  .refine((x) => /^\d{4}-/.test(x) && !x.startsWith("0000"));
const timeZone = z
  .string()
  .max(80)
  .regex(/^[A-Za-z][A-Za-z0-9_+/-]*$/)
  .refine((x) => {
    try {
      new Intl.DateTimeFormat("es", { timeZone: x });
      return true;
    } catch {
      return false;
    }
  });
const streamUrl = z
  .url({ protocol: /^https$/ })
  .max(512)
  .refine((x) => {
    const u = new URL(x);
    return !u.username && !u.password && !u.hash;
  })
  .nullable()
  .default(null);
const positive = amount.refine((x) => x !== "0.00");
const count = z.int().positive().max(2147483647);
const index = z.int().nonnegative().max(2147483647);
const photo = z.strictObject({
  mediaId: id,
  slot: z.enum(["primary", "additional", "og"]),
  alt: text(240),
});
const images = z
  .array(photo)
  .max(24)
  .refine(
    (rows) =>
      new Set(
        rows.map((i) =>
          i.slot === "additional" ? i.slot + i.mediaId : i.slot,
        ),
      ).size === rows.length,
  );
const identity = {
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9._-]{0,63}$/),
  slug: slug.optional(),
};
const editorial = {
  name: text(150),
  summary: text(320),
  description: text(5000),
  seo: z
    .strictObject({
      title: text(100).optional(),
      description: text(320).optional(),
    })
    .default({}),
  images: images.default([]),
  featured: z.boolean().default(false),
  streamUrl,
};
const critical = {
  unitPrice: positive,
  currency,
  capacity: count,
  publishAt: instant,
  opensAt: instant,
  closesAt: instant,
  drawAt: instant,
  timeZone,
  ticketMode: z.enum(["INCREMENTAL_POOL", "LEGACY"]),
  numberFrom: index,
  numberTo: index,
  ticketWidth: z.int().min(1).max(20).nullish(),
  blockSize: count.nullable().default(null),
  refillThreshold: index.nullable().default(null),
  winnerMode: z.enum(["INTERNAL_DRAW", "EXTERNAL_RESULT"]),
};
export const criticalKeys = Object.keys(critical);
export const eventBase = z.strictObject({
  ...identity,
  ...editorial,
  ...critical,
});
export const event = eventBase.refine(
  (v) =>
    v.publishAt <= v.opensAt &&
    v.opensAt < v.closesAt &&
    v.closesAt <= v.drawAt &&
    (v.ticketWidth == null || v.ticketWidth >= String(v.numberTo).length) &&
    v.numberTo - v.numberFrom + 1 >= v.capacity &&
    (v.ticketMode === "LEGACY"
      ? v.blockSize === null && v.refillThreshold === null
      : v.blockSize !== null &&
        v.refillThreshold !== null &&
        v.blockSize <= v.capacity &&
        v.refillThreshold < v.blockSize),
);
export const prizeBase = z.strictObject({
  name: text(150),
  description: text(3000),
  deliveryConditions: text(2000),
  position: count,
  referenceValue: positive.nullable().default(null),
  currency: currency.nullable().default(null),
  images: images
    .refine((rows) => rows.every((i) => i.slot !== "og"))
    .default([]),
});
export const prize = prizeBase.refine(
  (v) => (v.referenceValue === null) === (v.currency === null),
);
export const terms = z.strictObject({
  eventVersion: version,
  title: text(180),
  content: z
    .array(z.strictObject({ heading: text(160), body: text(4000) }))
    .min(1)
    .max(40),
});
export const parent = z.strictObject({ eventVersion: version });
export const prizeCreate = parent
  .extend(prizeBase.shape)
  .refine((v) => (v.referenceValue === null) === (v.currency === null));
export const patch = z
  .looseObject({ version })
  .refine(
    (v) =>
      Object.keys(v).length > 1 &&
      !["code", "slug"].some((k) => Object.hasOwn(v, k)),
  );
export const prizeRevision = z.strictObject({ version, eventVersion: version });
export const prizePatch = z
  .looseObject({ version, eventVersion: version })
  .refine((v) => Object.keys(v).length > 2);
export const states = z.enum([
  "DRAFT",
  "SCHEDULED",
  "OPEN",
  "PAUSED",
  "SALES_CLOSED",
  "RECONCILING",
  "READY_TO_DRAW",
  "COMPLETED",
  "CANCELLED",
]);
export const page = z.strictObject(pagination);
export const adminQuery = page.extend({ state: states.optional() });
export const publicQuery = page.extend({
  featured: z.enum(["true", "false"]).optional(),
  state: z.enum(["SCHEDULED", "OPEN", "PAUSED", "SALES_CLOSED"]).optional(),
});
export type EventData = z.infer<typeof event>;
export type PrizeData = z.infer<typeof prize>;
export type State = z.infer<typeof states>;
export type Query = z.infer<typeof adminQuery> & { featured?: string };
export type Terms = z.infer<typeof terms>;
