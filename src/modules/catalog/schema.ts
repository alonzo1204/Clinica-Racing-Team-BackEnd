import { z } from "zod";
import { pagination } from "../audit/audit.service.js";
import { slug, version, status } from "../workshop/schema.js";
import { ValidationError } from "../../shared/errors/http.js";
export const id = z.uuid().toLowerCase();
const text = (n: number) =>
  z
    .string()
    .normalize("NFKC")
    .trim()
    .min(1)
    .max(n)
    .regex(/^[^<>]*$/)
    .refine((v) => !v.includes(String.fromCharCode(0)));
const name = text(150).transform((s) => s.replace(/\s+/g, " "));
export const normalize = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
const normalized = text(100).transform(normalize).pipe(z.string().min(1));
const order = z.int().min(0).max(10000);
const seo = z.strictObject({
  title: text(100).optional(),
  description: text(320).optional(),
});
const key = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,47}$/)
  .refine((k) => !["constructor", "prototype"].includes(k));
const named = {
  name,
  slug: slug.optional(),
  description: text(2000).nullable().default(null),
};
export const brand = z.strictObject({
  ...named,
  classification: z.enum(["PRODUCT", "MOTORCYCLE", "BOTH"]),
  logoId: id.nullable().default(null),
  website: z
    .url({ protocol: /^https$/ })
    .max(512)
    .refine((s) => {
      const u = new URL(s);
      return !u.username && !u.password;
    })
    .nullable()
    .default(null),
});
export const category = z.strictObject({
  ...named,
  parentId: id.nullable().default(null),
  imageId: id.nullable().default(null),
  seoImageId: id.nullable().default(null),
  order: order.default(0),
  active: z.boolean().default(true),
  seo: seo.default({}),
});
const attrType = z.enum([
  "TEXT",
  "NUMBER",
  "BOOLEAN",
  "SELECT",
  "MULTI_SELECT",
]);
export const attribute = z
  .strictObject({
    name,
    categoryId: id,
    key,
    type: attrType,
    unit: text(24).nullable().default(null),
    options: z.array(text(80)).max(100).default([]),
    required: z.boolean().default(false),
    filterable: z.boolean().default(false),
    order: order.default(0),
  })
  .refine(
    (v) =>
      ["SELECT", "MULTI_SELECT"].includes(v.type) === v.options.length > 0 &&
      new Set(v.options.map(normalize)).size === v.options.length,
  );
export type Definition = z.infer<typeof attribute>;
export function validTrade(value: string) {
  const digits = [...value].reverse().map(Number);
  return (
    digits.reduce((total, n, i) => total + n * (i % 2 ? 3 : 1), 0) % 10 === 0 &&
    !/^0+$/.test(value)
  );
}
export const identifier = z
  .strictObject({
    type: z.enum(["MPN", "OEM_PART_NUMBER", "EAN", "UPC", "OTHER"]),
    code: text(100),
    manufacturerId: id.optional(),
    context: normalized.optional(),
  })
  .refine((v) => {
    if (v.type === "MPN" || v.type === "OEM_PART_NUMBER")
      return !!v.manufacturerId;
    if (v.manufacturerId) return false;
    if (v.type === "OTHER") return true;
    const digits = v.code.replace(/[ -]/g, "");
    return (
      !v.context &&
      (v.type === "UPC" ? /^\d{12}$/ : /^(?:\d{8}|\d{13})$/).test(digits) &&
      validTrade(digits)
    );
  });
export const canonical = (v: z.infer<typeof identifier>) =>
  ["EAN", "UPC"].includes(v.type)
    ? v.code.replace(/[ -]/g, "").padStart(14, "0")
    : normalize(v.code).replace(/[ -]/g, "");
export const year = z.int().min(1885).max(2100);
const fit = z
  .strictObject({
    manufacturerId: id,
    model: normalized,
    generation: normalized.optional(),
    variant: normalized.optional(),
    yearFrom: year,
    yearTo: year,
    notes: text(500).optional(),
  })
  .refine((v) => v.yearFrom <= v.yearTo);
const photo = z.strictObject({
  slot: z.enum(["primary", "additional", "og"]),
  mediaId: id,
  alt: text(240),
});
export const amount = z.string().regex(/^(?:0|[1-9]\d{0,11})\.\d{2}$/);
export const currency = z.string().regex(/^[A-Z]{3}$/);
export const availability = z.enum(["AVAILABLE", "OUT_OF_STOCK"]);
const date = z.iso.datetime({ offset: true }).nullable();
export const product = z
  .strictObject({
    name,
    slug: slug.optional(),
    sku: z
      .string()
      .normalize("NFKC")
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9._-]{0,63}$/),
    brandId: id,
    categoryId: id,
    summary: text(320),
    description: text(5000),
    currency,
    priceMode: z.enum(["FIXED", "CONSULT"]),
    price: amount.nullable().default(null),
    availability,
    featured: z.boolean().default(false),
    publishAt: date.default(null),
    unpublishAt: date.default(null),
    seo: seo.default({}),
    images: z.array(photo).max(24).default([]),
    identifiers: z.array(identifier).max(64).default([]),
    attributes: z
      .record(
        key,
        z.union([
          text(240),
          z.number().min(-1e12).max(1e12),
          z.boolean(),
          z.array(text(80)).min(1).max(100),
        ]),
      )
      .default({}),
    fitment: z
      .enum(["UNIVERSAL", "SPECIFIC", "UNSPECIFIED"])
      .default("UNSPECIFIED"),
    compatibilities: z.array(fit).max(100).default([]),
  })
  .refine((v) => {
    if (
      v.priceMode === "FIXED"
        ? !v.price || v.price === "0.00"
        : v.price !== null
    )
      return false;
    if ((v.fitment === "SPECIFIC") !== !!v.compatibilities.length) return false;
    if (
      v.publishAt &&
      v.unpublishAt &&
      Date.parse(v.publishAt) >= Date.parse(v.unpublishAt)
    )
      return false;
    const imageKeys = v.images.map((i) =>
      i.slot === "additional" ? i.slot + i.mediaId : i.slot,
    );
    const fitKeys = v.compatibilities.map((x) =>
      JSON.stringify([
        x.manufacturerId,
        x.model,
        x.generation,
        x.variant,
        x.yearFrom,
        x.yearTo,
      ]),
    );
    const codes = v.identifiers.map(canonical);
    return (
      new Set(imageKeys).size === imageKeys.length &&
      new Set(fitKeys).size === fitKeys.length &&
      codes.every(Boolean)
    );
  });
export type Product = z.infer<typeof product>;
export const schemas = {
  brand,
  category,
  product_attribute: attribute,
  product,
};
export type Resource = keyof typeof schemas;
export const resources = {
  brand: "brands",
  category: "categories",
  product_attribute: "attributes",
  product: "",
} as const;
export function checkValues(
  definitions: Definition[],
  values: Product["attributes"],
) {
  const map = new Map(definitions.map((d) => [d.key, d]));
  if (definitions.some((d) => d.required && !Object.hasOwn(values, d.key)))
    throw new ValidationError();
  for (const [key, value] of Object.entries(values)) {
    const d = map.get(key);
    if (!d) throw new ValidationError();
    const valid = {
      TEXT: typeof value === "string",
      NUMBER: typeof value === "number",
      BOOLEAN: typeof value === "boolean",
      SELECT: typeof value === "string" && d.options.includes(value),
      MULTI_SELECT:
        Array.isArray(value) &&
        value.every((x) => d.options.includes(x)) &&
        new Set(value).size === value.length,
    };
    if (!valid[d.type]) throw new ValidationError();
  }
}
export const listQuery = z.strictObject({
  ...pagination,
  categoryId: id.optional(),
});
export const productQuery = z.strictObject({
  ...pagination,
  brandId: id.optional(),
  categoryId: id.optional(),
  availability: availability.optional(),
  featured: z.enum(["true", "false"]).optional(),
  minPrice: amount.optional(),
  maxPrice: amount.optional(),
  currency: currency.optional(),
  q: text(100).optional(),
  sort: z.enum(["recent", "name", "priceAsc", "priceDesc"]).default("recent"),
  attribute: key.optional(),
  value: text(240).optional(),
});
const filtersValid = (q: z.infer<typeof productQuery>) =>
  !!q.attribute === !!q.value &&
  (!q.attribute || !!q.categoryId) &&
  (!q.minPrice ||
    !q.maxPrice ||
    q.minPrice.padStart(15, "0") <= q.maxPrice.padStart(15, "0"));
export const publicQuery = productQuery.refine(filtersValid);
export const adminQuery = productQuery
  .extend({ status: status.optional() })
  .refine(filtersValid);
export type Query = z.infer<typeof adminQuery>;
export const patch = z
  .looseObject({ version })
  .refine(
    (v) =>
      Object.keys(v).length > 1 &&
      ![
        "id",
        "slug",
        "key",
        "status",
        "createdAt",
        "updatedAt",
        "archivedAt",
      ].some((k) => Object.hasOwn(v, k)),
  );
