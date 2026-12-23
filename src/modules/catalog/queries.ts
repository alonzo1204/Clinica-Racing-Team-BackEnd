import { ValidationError, NotFoundError } from "../../shared/errors/http.js";
import type { Config } from "../../config/env.js";
import type { Store } from "../identity/store.js";
import { readPublic } from "../settings/settings.service.js";
import type { Definition, Product, Query, Resource } from "./schema.js";
export const tables = {
  brand: "brands",
  category: "product_categories",
  product_attribute: "product_attribute_definitions",
  product: "products",
} as const;
const common =
  'x.id,x.version,x.archived_at AS "archivedAt",x.created_at AS "createdAt",x.updated_at AS "updatedAt"';
export const definitionColumns =
  'x.name,x.category_id AS "categoryId",x.key,x.data_type AS type,x.unit,x.options,x.required,x.filterable,x.display_order AS "order"';
const columns = {
  brand:
    'x.name,x.slug,x.description,x.classification,x.website,x.logo_id AS "logoId"',
  category:
    'x.name,x.slug,x.description,x.parent_id AS "parentId",x.image_id AS "imageId",x.seo_image_id AS "seoImageId",x.seo,x.active,x.display_order AS "order"',
  product_attribute: definitionColumns,
};
type Metadata = {
  id: string;
  version: number;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};
export type Reference = Metadata & Record<string, unknown>;
export function references(
  store: Store,
  kind: Exclude<Resource, "product">,
  q: { page: number; pageSize: number; categoryId?: string },
  id?: string,
  lock = false,
) {
  const order = kind === "brand" ? "x.name" : "x.display_order";
  return store.rows<Reference>(
    `SELECT ${common},${columns[kind]} FROM ${tables[kind]} x
 WHERE ($1::uuid IS NULL OR x.id=$1) AND ($2::uuid IS NULL OR ${kind === "product_attribute" ? "x.category_id" : "x.id"}=$2)
 ORDER BY ${order},x.id LIMIT $3 OFFSET $4 ${lock ? "FOR UPDATE" : ""}`,
    id ?? null,
    q.categoryId ?? null,
    q.pageSize,
    (q.page - 1) * q.pageSize,
  );
}
export async function publicReferences(
  store: Store,
  kind: "brand" | "category",
  q: { page: number; pageSize: number },
) {
  const limit = [q.pageSize, (q.page - 1) * q.pageSize];
  if (kind === "brand")
    return store.rows(
      `SELECT b.id,b.name,b.slug,b.description,b.website,b.classification,m.id AS "logoId" FROM brands b
 LEFT JOIN media_assets m ON m.id=b.logo_id AND m.visibility='public' AND m.status='available'
 WHERE b.archived_at IS NULL AND b.classification IN ('PRODUCT','BOTH') ORDER BY b.name,b.id LIMIT $1 OFFSET $2`,
      ...limit,
    );
  return store.rows(
    `SELECT c.id,c.name,c.slug,c.parent_id AS "parentId",c.description,c.seo,c.display_order AS "order",m.id AS "imageId",g.id AS "seoImageId",
 coalesce((SELECT jsonb_agg(jsonb_build_object('key',d.key,'name',d.name,'type',d.data_type,'unit',d.unit,'options',d.options,'filterable',d.filterable) ORDER BY d.display_order,d.id)
 FROM product_attribute_definitions d WHERE d.category_id=c.id AND d.archived_at IS NULL),'[]') AS attributes
 FROM visible_product_categories c
 LEFT JOIN media_assets m ON m.id=c.image_id AND m.visibility='public' AND m.status='available'
 LEFT JOIN media_assets g ON g.id=c.seo_image_id AND g.visibility='public' AND g.status='available'
 ORDER BY c.display_order,c.id LIMIT $1 OFFSET $2`,
    ...limit,
  );
}
export type Row = Product &
  Metadata & {
    slug: string;
    status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
    brandName: string;
    categoryName: string;
  };
const visible = `x.status='PUBLISHED' AND x.archived_at IS NULL AND x.publish_at<=now()
 AND (x.unpublish_at IS NULL OR now()<x.unpublish_at) AND b.archived_at IS NULL AND b.classification IN ('PRODUCT','BOTH')
 AND EXISTS(SELECT FROM visible_product_categories v WHERE v.id=x.category_id)
 AND EXISTS(SELECT FROM product_images i JOIN media_assets m ON i.media_id=m.id WHERE i.product_id=x.id AND i.slot='primary' AND m.visibility='public' AND m.status='available' AND m.purpose='product')`;
const orderBy = {
  recent: "x.created_at DESC",
  name: "x.name ASC",
  priceAsc: "x.price ASC NULLS LAST",
  priceDesc: "x.price DESC NULLS LAST",
};
export function definitions(tx: Store, category: string) {
  return tx.rows<Definition>(
    `SELECT ${definitionColumns} FROM product_attribute_definitions x WHERE x.category_id=$1 AND x.archived_at IS NULL`,
    category,
  );
}
async function attributeFilter(tx: Store, q: Query) {
  if (!q.attribute || !q.categoryId || !q.value) return null;
  const d = (await definitions(tx, q.categoryId)).find(
    (d) => d.filterable && d.key === q.attribute,
  );
  if (!d) throw new ValidationError();
  let value: unknown = q.value;
  if (d.type === "NUMBER") {
    if (!/^-?\d+(\.\d+)?$/.test(q.value) || !Number.isFinite(Number(q.value)))
      throw new ValidationError();
    value = Number(q.value);
  }
  if (d.type === "BOOLEAN") {
    if (!["true", "false"].includes(q.value)) throw new ValidationError();
    value = q.value === "true";
  }
  if (d.type === "MULTI_SELECT") value = [q.value];
  return JSON.stringify({ [d.key]: value });
}
export async function products(
  store: Store,
  q: Query,
  opts: {
    admin?: boolean;
    id?: string;
    slug?: string;
    lock?: boolean;
    currency?: string;
  } = {},
) {
  const amount = q.minPrice || q.maxPrice || q.sort.startsWith("price");
  const rows = await store.rows<Row>(
    `SELECT ${common},x.name,x.slug,x.sku,x.brand_id AS "brandId",x.category_id AS "categoryId",b.name AS "brandName",c.name AS "categoryName",
 x.summary,x.description,x.price::text AS price,x.price_mode AS "priceMode",x.currency,x.availability,x.status,x.featured,x.seo,x.attributes,x.fitment,
 x.publish_at AS "publishAt",x.unpublish_at AS "unpublishAt",
 COALESCE((SELECT jsonb_agg(jsonb_build_object('mediaId',i.media_id,'slot',i.slot,'alt',i.alt) ORDER BY i.position)
 FROM product_images i JOIN media_assets m ON i.media_id=m.id WHERE i.product_id=x.id ${opts.admin ? "" : "AND m.visibility='public' AND m.status='available' AND m.purpose='product'"}),'[]') images,
 COALESCE((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('type',j.type,'code',j.code,'manufacturerId',j.manufacturer_id,'context',nullif(j.context,''))) ORDER BY j.type,j.normalized,j.id)
 FROM product_identifiers j WHERE j.product_id=x.id),'[]') identifiers,
 COALESCE((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('manufacturerId',f.manufacturer_id,'model',f.model,'generation',nullif(f.generation,''),'variant',nullif(f.variant,''),'yearFrom',f.year_from,'yearTo',f.year_to,'notes',f.notes${opts.admin ? "" : ",'manufacturerName',maker.name"})) ORDER BY maker.name,f.model,f.year_from,f.id)
 FROM product_compatibilities f JOIN brands maker ON maker.id=f.manufacturer_id WHERE f.product_id=x.id),'[]') compatibilities
 FROM products x JOIN brands b ON x.brand_id=b.id JOIN product_categories c ON x.category_id=c.id
 WHERE ${opts.admin ? "TRUE" : visible}
 AND ($1::uuid IS NULL OR x.id=$1) AND ($2::text IS NULL OR x.slug=$2)
 AND ($3::uuid IS NULL OR x.brand_id=$3) AND ($4::uuid IS NULL OR x.category_id=$4)
 AND ($5::text IS NULL OR x.availability=$5) AND ($6::boolean IS NULL OR x.featured=$6)
 AND ($7::numeric IS NULL OR x.price>=$7) AND ($8::numeric IS NULL OR x.price<=$8)
 AND ($9::text IS NULL OR x.currency=$9) AND ($10::text IS NULL OR x.status=$10)
 AND ($11::text IS NULL OR strpos(lower(concat_ws(' ',x.name,x.summary,x.description,x.sku,b.name,c.name)),lower($11))>0 OR EXISTS(SELECT FROM product_identifiers j WHERE j.product_id=x.id AND strpos(lower(j.code),lower($11))>0))
 AND ($12::jsonb IS NULL OR x.attributes @> $12)
 ORDER BY ${orderBy[q.sort]},x.id LIMIT $13 OFFSET $14 ${opts.lock ? "FOR UPDATE OF x" : ""}`,
    opts.id ?? null,
    opts.slug ?? null,
    q.brandId ?? null,
    q.categoryId ?? null,
    q.availability ?? null,
    q.featured ?? null,
    q.minPrice ?? null,
    q.maxPrice ?? null,
    q.currency ?? (amount ? (opts.currency ?? null) : null),
    opts.admin ? (q.status ?? null) : null,
    q.q ?? null,
    await attributeFilter(store, q),
    q.pageSize,
    (q.page - 1) * q.pageSize,
  );
  for (const r of rows)
    for (const k of ["publishAt", "unpublishAt"] as const) {
      const d: unknown = r[k];
      if (d instanceof Date) r[k] = d.toISOString();
    }
  return rows;
}
export async function publicProducts(
  store: Store,
  c: Config,
  q: Query,
  slug?: string,
) {
  const rows = await products(store, q, { slug, currency: c.APP_CURRENCY });
  if (slug && !rows.length) throw new NotFoundError();
  const settings = await readPublic(store);
  const items = rows.map((r) => {
    const url = c.PUBLIC_SITE_ORIGIN
      ? c.PUBLIC_SITE_ORIGIN + "/productos/" + r.slug
      : null;
    const message = [settings.whatsappMessage, r.name, "SKU " + r.sku, url]
      .filter(Boolean)
      .join("\n");
    const whatsappUrl = settings.whatsapp
      ? "https://wa.me/" +
        settings.whatsapp.slice(1) +
        "?text=" +
        encodeURIComponent(message)
      : null;
    return {
      id: r.id,
      name: r.name,
      slug: r.slug,
      sku: r.sku,
      brand: { id: r.brandId, name: r.brandName },
      category: { id: r.categoryId, name: r.categoryName },
      summary: r.summary,
      description: r.description,
      priceMode: r.priceMode,
      price: r.price,
      currency: r.currency,
      availability: r.availability,
      featured: r.featured,
      images: r.images.map((i) => ({
        ...i,
        url: c.API_PREFIX + "/public/media/" + i.mediaId + "/large",
      })),
      seo: r.seo,
      attributes: r.attributes,
      identifiers: r.identifiers,
      fitment: r.fitment,
      compatibilities: r.compatibilities,
      url,
      whatsappUrl,
    };
  });
  return slug ? items[0] : { page: q.page, pageSize: q.pageSize, items };
}
