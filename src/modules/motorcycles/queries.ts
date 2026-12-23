import type { z } from "zod";
import type { Config } from "../../config/env.js";
import { NotFoundError } from "../../shared/errors/http.js";
import type { Store } from "../identity/store.js";
import { readPublic } from "../settings/settings.service.js";
import { whatsappLink } from "../settings/whatsapp.js";
import type { Listing, Model, Query, modelQuery } from "./schema.js";
type Meta = {
  id: string;
  version: number;
  slug: string;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
};
export type ModelRow = Model & Meta;
export type Row = {
  effectivePrice: string | null;
  saving: string;
  promotion: unknown;
} & Listing &
  Meta & {
    status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
    modelVersion: number;
    specifications: Model["specifications"];
    brand: { id: string; name: string };
    model: {
      id: string;
      name: string;
      segment: string;
      generation: string | null;
      variant: string | null;
    };
  };
const meta =
  'id,version,slug,created_at AS "createdAt",updated_at AS "updatedAt",archived_at AS "archivedAt"';
type Options = z.infer<typeof modelQuery>;
export function models(tx: Store, q: Options, id?: string, lock = false) {
  return tx.rows<ModelRow>(
    `SELECT ${meta},name,brand_id AS "brandId",generation,variant,year_from AS "yearFrom",year_to AS "yearTo",segment,active,specifications FROM motorcycle_models
 WHERE ($1::uuid IS NULL OR id=$1) AND ($2::uuid IS NULL OR brand_id=$2) AND ($3::text IS NULL OR segment=$3)
 ORDER BY name,id LIMIT $4 OFFSET $5 ${lock ? "FOR UPDATE" : ""}`,
    id ?? null,
    q.brandId ?? null,
    q.segment ?? null,
    q.pageSize,
    (q.page - 1) * q.pageSize,
  );
}
const choices = {
  brands: "b.id,b.name,b.slug",
  models:
    'm.id,m.name,m.slug,m.brand_id AS "brandId",m.segment,m.generation,m.variant,m.year_from AS "yearFrom",m.year_to AS "yearTo"',
  segments: "m.segment",
};
export function options(tx: Store, type: keyof typeof choices, q: Options) {
  return tx.rows(
    `SELECT DISTINCT ${choices[type]} FROM visible_motorcycles l JOIN motorcycle_models m ON m.id=l.model_id JOIN brands b ON b.id=m.brand_id
 WHERE ($1::uuid IS NULL OR b.id=$1) AND ($2::text IS NULL OR m.segment=$2) ORDER BY ${type === "segments" ? "m.segment" : "2,1"} LIMIT $3 OFFSET $4`,
    q.brandId ?? null,
    q.segment ?? null,
    q.pageSize,
    (q.page - 1) * q.pageSize,
  );
}
const order = {
  recent: "l.created_at DESC",
  priceAsc: "l.price ASC NULLS LAST",
  priceDesc: "l.price DESC NULLS LAST",
  yearAsc: "l.model_year ASC",
  yearDesc: "l.model_year DESC",
  mileageAsc: "l.mileage ASC NULLS LAST",
  mileageDesc: "l.mileage DESC NULLS LAST",
};
export async function listings(
  tx: Store,
  q: Query,
  admin: boolean,
  currency: string,
  id?: string,
  slug?: string,
) {
  const money = q.minPrice || q.maxPrice || q.sort.startsWith("price");
  const rows = await tx.rows<Row>(
    `SELECT l.id,l.version,l.slug,l.created_at AS "createdAt",l.updated_at AS "updatedAt",l.archived_at AS "archivedAt",
 l.model_id AS "modelId",l.model_version AS "modelVersion",l.specifications,l.code,l.title,l.model_year AS "modelYear",l.manufacture_year AS "manufactureYear",l.condition,l.mileage,l.details,
 l.price::text AS price,${admin ? "" : `l.effective_price::text AS "effectivePrice",l.saving::text AS saving,l.promotion,`}l.price_mode AS "priceMode",l.currency,l.availability,l.featured,l.status,l.publish_at AS "publishAt",l.unpublish_at AS "unpublishAt",
 jsonb_build_object('id',b.id,'name',b.name) brand,
 jsonb_build_object('id',m.id,'name',m.name,'segment',m.segment,'variant',m.variant,'generation',m.generation) model,
 coalesce((SELECT jsonb_agg(jsonb_build_object('slot',i.slot,'mediaId',i.media_id,'alt',i.alt) ORDER BY i.position) FROM motorcycle_images i JOIN media_assets a ON a.id=i.media_id WHERE i.listing_id=l.id ${admin ? "" : "AND a.visibility='public' AND a.status='available' AND a.purpose='motorcycle'"}),'[]') images
 FROM ${admin ? "motorcycle_listings" : "priced_motorcycles"} l JOIN motorcycle_models m ON m.id=l.model_id JOIN brands b ON b.id=m.brand_id
 WHERE ($1::uuid IS NULL OR l.id=$1) AND ($2::text IS NULL OR l.slug=$2)
 AND ($3::uuid IS NULL OR b.id=$3) AND ($4::uuid IS NULL OR m.id=$4) AND ($5::text IS NULL OR m.segment=$5)
 AND ($6::text IS NULL OR l.condition=$6) AND ($7::text IS NULL OR l.availability=$7)
 AND ($8::int IS NULL OR l.model_year >= $8) AND ($9::int IS NULL OR l.model_year <= $9)
 AND ($10::numeric IS NULL OR (l.specifications->>'displacementCc')::numeric >= $10) AND ($11::numeric IS NULL OR (l.specifications->>'displacementCc')::numeric <= $11)
 AND ($12::int IS NULL OR l.mileage >= $12) AND ($13::int IS NULL OR l.mileage <= $13)
 AND ($14::numeric IS NULL OR ${admin ? "l.price" : "l.effective_price"} >= $14) AND ($15::numeric IS NULL OR ${admin ? "l.price" : "l.effective_price"} <= $15)
 AND ($16::text IS NULL OR l.currency=$16) AND ($17::boolean IS NULL OR l.featured=$17)
 AND ($18::text IS NULL OR l.status=$18)
 AND ($19::text IS NULL OR strpos(lower(concat_ws(' ',l.code,l.title,l.details->>'summary',l.details->>'description',b.name,m.name,m.variant)),lower($19))>0)
 ORDER BY ${admin ? order[q.sort] : order[q.sort].replace(".price", ".effective_price")},l.id LIMIT $20 OFFSET $21`,
    id ?? null,
    slug ?? null,
    q.brandId ?? null,
    q.modelId ?? null,
    q.segment ?? null,
    q.condition ?? null,
    q.availability ?? null,
    q.minYear ?? null,
    q.maxYear ?? null,
    q.minCc ?? null,
    q.maxCc ?? null,
    q.minMileage ?? null,
    q.maxMileage ?? null,
    q.minPrice ?? null,
    q.maxPrice ?? null,
    q.currency ?? (money ? currency : null),
    q.featured ?? null,
    q.status ?? null,
    q.q ?? null,
    q.pageSize,
    (q.page - 1) * q.pageSize,
  );
  for (const row of rows)
    for (const k of ["publishAt", "unpublishAt"] as const) {
      const v: unknown = row[k];
      if (v instanceof Date) row[k] = v.toISOString();
    }
  return rows;
}
export const single = { page: 1, pageSize: 1, sort: "recent" } as const;
export async function detail(tx: Store, id: string) {
  const [row] = await listings(tx, single, true, "", id);
  if (!row) throw new NotFoundError();
  return row;
}
export async function visible(tx: Store, c: Config, q: Query, slug?: string) {
  const rows = await listings(tx, q, false, c.APP_CURRENCY, undefined, slug);
  if (slug && !rows.length) throw new NotFoundError();
  const settings = await readPublic(tx);
  const items = rows.map((r) => {
    const url = c.PUBLIC_SITE_ORIGIN
      ? c.PUBLIC_SITE_ORIGIN + "/motocicletas/" + r.slug
      : null;
    const whatsappUrl =
      r.availability === "AVAILABLE"
        ? whatsappLink(settings, [
            r.brand.name,
            r.model.name,
            String(r.modelYear),
            r.condition === "NEW" ? "Nueva" : "Usada",
            r.code,
            url,
          ])
        : null;
    return {
      id: r.id,
      slug: r.slug,
      code: r.code,
      title: r.title,
      brand: r.brand,
      model: r.model,
      modelYear: r.modelYear,
      manufactureYear: r.manufactureYear,
      condition: r.condition,
      mileage: r.mileage,
      details: r.details,
      specifications: r.specifications,
      priceMode: r.priceMode,
      price: r.price,
      effectivePrice: r.effectivePrice,
      saving: r.saving,
      promotion: r.promotion,
      currency: r.currency,
      availability: r.availability,
      featured: r.featured,
      images: r.images.map((i) => ({
        ...i,
        url: c.API_PREFIX + "/public/media/" + i.mediaId + "/large",
      })),
      url,
      whatsappUrl,
    };
  });
  return slug ? items[0] : { page: q.page, pageSize: q.pageSize, items };
}
