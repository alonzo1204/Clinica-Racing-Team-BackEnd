import { z } from "zod";
import { id, amount, currency, year, normalize } from "../catalog/schema.js";
import { pagination } from "../audit/audit.service.js";
import { slug, status, version } from "../workshop/schema.js";
export const commercialText = (max: number) =>
  z
    .string()
    .normalize("NFKC")
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^<>]*$/)
    .refine(
      (v) =>
        !v.includes(String.fromCharCode(0)) &&
        !/(?:\b(?:dni|vin|chasis\s*(?:nro|n°)|n[uú]mero de motor)\b|\b[a-hj-npr-z0-9]{17}\b|\b\d{8,}\b|@)/i.test(
          v,
        ),
    );
const label = commercialText(120);
const tags = z.array(label).max(32);
const segment = z.enum([
  "SPORT",
  "SUPERSPORT",
  "NAKED",
  "ADVENTURE",
  "TOURING",
  "SPORT_TOURING",
  "CRUISER",
  "SCOOTER",
  "OFF_ROAD",
  "DUAL_SPORT",
  "CLASSIC",
  "COMMUTER",
  "OTHER",
]);
const measure = (max: number) => z.number().min(0).max(max);
const flag = z.boolean();
export const specifications = z
  .strictObject({
    displacementCc: measure(50000),
    cylinders: z.int().min(1).max(48),
    engineConfiguration: label,
    cooling: label,
    powerKw: measure(5000),
    powerRpm: z.int().min(0).max(100000),
    torqueNm: measure(50000),
    torqueRpm: z.int().min(0).max(100000),
    fuelSystem: label,
    fuelType: label,
    transmission: label,
    gears: z.int().min(0).max(32),
    finalDrive: label,
    clutch: label,
    weightKg: measure(5000),
    weightType: z.enum(["DRY", "WET", "CURB", "OTHER"]),
    seatHeightMm: measure(2500),
    tankLitres: measure(500),
    wheelbaseMm: measure(10000),
    frontSuspension: label,
    rearSuspension: label,
    frontBrakes: label,
    rearBrakes: label,
    abs: flag,
    frontTyre: label,
    rearTyre: label,
    tractionControl: flag,
    ridingModes: tags,
    quickshifter: flag,
    rideByWire: flag,
    technology: tags,
    electricPowerKw: measure(5000),
    batteryKwh: measure(2000),
    rangeKm: measure(10000),
    extra: z
      .array(
        z.strictObject({
          name: label,
          value: z.union([label, z.number().min(-1e9).max(1e9), flag]),
          unit: commercialText(24).optional(),
        }),
      )
      .max(24),
  })
  .partial();
const named = label.refine((v) => !!normalize(v));
const modelFields = {
  brandId: id,
  name: named,
  slug: commercialText(240).pipe(slug).optional(),
  generation: named.nullable().default(null),
  variant: named.nullable().default(null),
  segment,
  yearFrom: year,
  yearTo: year,
  active: flag.default(true),
  specifications: specifications.default({}),
};
export const model = z
  .strictObject(modelFields)
  .refine((m) => m.yearFrom <= m.yearTo);
export const modelPatch = z
  .strictObject({
    version,
    active: flag.optional(),
    specifications: specifications.optional(),
  })
  .refine((v) => Object.keys(v).length > 1);
const condition = z.enum(["NEW", "USED"]);
const availability = z.enum(["AVAILABLE", "SOLD", "UNAVAILABLE"]);
const date = z.iso
  .datetime({ offset: true })
  .refine(
    (x) =>
      /^\d{4}-/.test(x) &&
      !x.startsWith("0000") &&
      (!x.includes(".") || /\.\d{1,3}(Z|[+-])/.test(x)),
  )
  .nullable();
const photo = z.strictObject({
  mediaId: id,
  slot: z.enum(["primary", "additional", "og"]),
  alt: commercialText(240),
});
const note = commercialText(600).nullable().default(null);
export const details = z.strictObject({
  summary: commercialText(320),
  description: commercialText(5000),
  color: label.nullable().default(null),
  location: label.nullable().default(null),
  features: tags.default([]),
  accessories: tags.default([]),
  observations: note,
  warranty: note,
  generalCondition: note,
  modifications: tags.default([]),
  maintenanceHistory: note,
  documentationStatus: z
    .enum(["CURRENT", "PENDING", "UNDER_REVIEW"])
    .nullable()
    .default(null),
  seo: z
    .strictObject({
      title: commercialText(100).optional(),
      description: commercialText(320).optional(),
    })
    .default({}),
});
const fields = {
  modelId: id,
  modelVersion: version.optional(),
  title: commercialText(150),
  slug: commercialText(240).pipe(slug).optional(),
  code: commercialText(64)
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9._-]{0,63}$/),
  modelYear: year,
  manufactureYear: year.nullable().default(null),
  condition,
  mileage: z.int().min(0).max(10000000).nullable().default(null),
  details,
  priceMode: z.enum(["FIXED", "CONSULT"]),
  price: amount.nullable().default(null),
  currency,
  availability,
  featured: flag.default(false),
  images: z.array(photo).max(24).default([]),
  publishAt: date.default(null),
  unpublishAt: date.default(null),
};
const base = z.strictObject(fields);
export const listing = base.refine((v) => {
  if (
    v.priceMode === "FIXED" ? !v.price || v.price === "0.00" : v.price !== null
  )
    return false;
  if (
    v.publishAt &&
    v.unpublishAt &&
    Date.parse(v.publishAt) >= Date.parse(v.unpublishAt)
  )
    return false;
  return (
    new Set(
      v.images.map((i) =>
        i.slot === "additional" ? i.slot + i.mediaId : i.slot,
      ),
    ).size === v.images.length
  );
});
export const listingPatch = z
  .looseObject({ version })
  .refine(
    (v) =>
      Object.keys(v).length > 1 &&
      !["slug", "modelId", "modelVersion", "code"].some((k) =>
        Object.hasOwn(v, k),
      ),
  );
export type Model = z.infer<typeof model>;
export type Listing = z.infer<typeof listing>;
const num = (max: number, min = 0) =>
  z
    .string()
    .regex(/^\d{1,8}$/)
    .transform(Number)
    .pipe(z.int().min(min).max(max))
    .optional();
export const page = z.strictObject(pagination);
export const modelQuery = page.extend({
  brandId: id.optional(),
  segment: segment.optional(),
});
const query = modelQuery.extend({
  modelId: id.optional(),
  condition: condition.optional(),
  availability: availability.optional(),
  featured: z.enum(["true", "false"]).optional(),
  q: commercialText(100).optional(),
  minYear: num(2100, 1885),
  maxYear: num(2100, 1885),
  minCc: num(50000),
  maxCc: num(50000),
  minMileage: num(10000000),
  maxMileage: num(10000000),
  minPrice: amount.optional(),
  maxPrice: amount.optional(),
  currency: currency.optional(),
  sort: z
    .enum([
      "recent",
      "priceAsc",
      "priceDesc",
      "yearAsc",
      "yearDesc",
      "mileageAsc",
      "mileageDesc",
    ])
    .default("recent"),
});
function ranges(q: z.infer<typeof query>) {
  return (
    (q.minYear ?? 0) <= (q.maxYear ?? 2100) &&
    (q.minCc ?? 0) <= (q.maxCc ?? 50000) &&
    (q.minMileage ?? 0) <= (q.maxMileage ?? 10000000) &&
    (!q.minPrice ||
      !q.maxPrice ||
      q.minPrice.padStart(15, "0") <= q.maxPrice.padStart(15, "0"))
  );
}
export const publicQuery = query.refine(ranges);
export const adminQuery = query
  .extend({ status: status.optional() })
  .refine(ranges);
export type Query = z.infer<typeof adminQuery>;
