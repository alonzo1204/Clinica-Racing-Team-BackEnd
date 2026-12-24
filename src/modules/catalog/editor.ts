import { UniqueConstraintError } from "sequelize";
import {
  ConflictError,
  ValidationError,
  NotFoundError,
} from "../../shared/errors/http.js";
import { AuditService } from "../audit/audit.service.js";
import { authorize } from "../identity/accounts.js";
import type { Actor } from "../identity/sessions.js";
import type { Store } from "../identity/store.js";
import { MediaService } from "../media/media.service.js";
import { slug } from "../workshop/schema.js";
import {
  normalize,
  schemas,
  canonical,
  checkValues,
  type Resource,
  type Product,
} from "./schema.js";
import { references, products, tables, definitions } from "./queries.js";
type Data = Record<string, unknown>;
type Action = "created" | "updated" | "published" | "unpublished" | "archived";
const single = { page: 1, pageSize: 1, sort: "recent" } as const;
export async function detail(tx: Store, kind: Resource, id: string) {
  const [row] =
    kind === "product"
      ? await products(tx, single, { admin: true, id })
      : await references(tx, kind, single, id);
  if (!row) throw new NotFoundError();
  return { ...row } as Data;
}
async function referenceData(
  tx: Store,
  kind: Exclude<Resource, "product">,
  input: Data,
  old?: Data,
) {
  if (kind === "brand") {
    const b = schemas.brand.safeParse(input);
    if (!b.success || !normalize(b.data.name)) throw new ValidationError();
    const v = b.data;
    if (
      old &&
      old.classification !== v.classification &&
      (await tx.one(
        `SELECT 1 WHERE
 ($2='MOTORCYCLE' AND EXISTS(SELECT FROM products WHERE brand_id=$1)) OR
 ($2='PRODUCT' AND EXISTS(SELECT FROM product_compatibilities WHERE manufacturer_id=$1))`,
        old.id,
        v.classification,
      ))
    )
      throw new ConflictError();
    await MediaService.lockPublic(tx, v.logoId ? [v.logoId] : [], ["branding"]);
    return {
      name: v.name,
      name_key: normalize(v.name),
      description: v.description,
      classification: v.classification,
      website: v.website,
      logo_id: v.logoId,
    };
  }
  if (kind === "category") {
    const cat = schemas.category.safeParse(input);
    if (!cat.success) throw new ValidationError();
    const v = cat.data;
    if (
      v.parentId &&
      (v.parentId === old?.id ||
        !(await tx.one(
          "SELECT FROM product_categories WHERE id=$1 AND archived_at IS NULL",
          v.parentId,
        )))
    )
      throw new ValidationError();
    await MediaService.lockPublic(
      tx,
      [v.imageId, v.seoImageId].filter((x): x is string => !!x),
      ["product"],
    );
    return {
      name: v.name,
      description: v.description,
      parent_id: v.parentId,
      image_id: v.imageId,
      seo_image_id: v.seoImageId,
      seo: JSON.stringify(v.seo),
      display_order: v.order,
      active: v.active,
    };
  }
  const attr = schemas.product_attribute.safeParse(input);
  if (!attr.success) throw new ValidationError();
  const v = attr.data;
  if (
    (old && old.categoryId !== v.categoryId) ||
    !(await tx.one(
      "SELECT id FROM product_categories WHERE id=$1 AND archived_at IS NULL",
      v.categoryId,
    ))
  )
    throw new ValidationError();
  if (
    old &&
    (old.type !== v.type ||
      old.unit !== v.unit ||
      JSON.stringify(old.options) !== JSON.stringify(v.options)) &&
    (await assigned(tx, old))
  )
    throw new ConflictError();
  if (
    v.required &&
    (await tx.one(
      "SELECT id FROM products WHERE category_id=$1 AND archived_at IS NULL AND NOT jsonb_exists(attributes,$2) LIMIT 1",
      v.categoryId,
      v.key,
    ))
  )
    throw new ConflictError();
  return {
    category_id: v.categoryId,
    name: v.name,
    key: v.key,
    data_type: v.type,
    unit: v.unit,
    options: JSON.stringify(v.options),
    required: v.required,
    filterable: v.filterable,
    display_order: v.order,
  };
}
function assigned(tx: Store, d: Data) {
  return tx.one(
    "SELECT id FROM products WHERE category_id=$1 AND jsonb_exists(attributes,$2) LIMIT 1",
    d.categoryId,
    d.key,
  );
}
async function archive(tx: Store, kind: Resource, old: Data): Promise<Data> {
  if (
    kind === "brand" &&
    (await tx.one(
      `SELECT 1 WHERE EXISTS(SELECT FROM products WHERE brand_id=$1) OR EXISTS(SELECT FROM product_identifiers WHERE manufacturer_id=$1) OR EXISTS(SELECT FROM product_compatibilities WHERE manufacturer_id=$1)`,
      old.id,
    ))
  )
    throw new ConflictError();
  if (kind === "product_attribute" && (await assigned(tx, old)))
    throw new ConflictError();
  return {
    archived_at: new Date(),
    ...(kind === "product" ? { status: "ARCHIVED" } : {}),
  };
}
async function productData(tx: Store, p: Product, published: boolean) {
  const publishAt =
    p.publishAt ?? (published ? new Date().toISOString() : null);
  if (
    published &&
    (!p.images.some((i) => i.slot === "primary") ||
      (p.unpublishAt &&
        Date.parse(p.unpublishAt) <=
          Math.max(Date.now(), Date.parse(publishAt!))))
  )
    throw new ValidationError();
  const makers = p.compatibilities.map((x) => x.manufacturerId);
  const codes = p.identifiers.flatMap((x) =>
    x.manufacturerId ? [x.manufacturerId] : [],
  );
  if (
    !(await tx.one(
      `SELECT b.id FROM brands b JOIN visible_product_categories c ON c.id=$2 WHERE b.id=$1 AND b.archived_at IS NULL AND b.classification IN ('PRODUCT','BOTH')
 AND NOT EXISTS(SELECT FROM unnest($3::uuid[]) u(id) WHERE NOT EXISTS(SELECT FROM brands m WHERE m.id=u.id AND m.archived_at IS NULL AND m.classification IN ('MOTORCYCLE','BOTH')))
 AND NOT EXISTS(SELECT FROM unnest($4::uuid[]) u(id) WHERE NOT EXISTS(SELECT FROM brands m WHERE m.id=u.id AND m.archived_at IS NULL))`,
      p.brandId,
      p.categoryId,
      makers,
      codes,
    ))
  )
    throw new ValidationError();
  checkValues(await definitions(tx, p.categoryId), p.attributes);
  await MediaService.lockPublic(
    tx,
    p.images.map((i) => i.mediaId),
    ["product"],
  );
  return {
    name: p.name,
    sku: p.sku,
    category_id: p.categoryId,
    brand_id: p.brandId,
    summary: p.summary,
    description: p.description,
    price: p.price,
    currency: p.currency,
    price_mode: p.priceMode,
    availability: p.availability,
    featured: p.featured,
    attributes: JSON.stringify(p.attributes),
    fitment: p.fitment,
    seo: JSON.stringify(p.seo),
    publish_at: publishAt,
    unpublish_at: p.unpublishAt,
    status: published ? "PUBLISHED" : "DRAFT",
  };
}
async function collections(tx: Store, id: string, p: Product, changes: Data) {
  if (changes.images) {
    await tx.rows(
      "DELETE FROM product_images WHERE product_id=$1 RETURNING media_id",
      id,
    );
    await tx.rows(
      `INSERT INTO product_images(product_id,media_id,position,alt,slot)
 SELECT $1,(x->>'mediaId')::uuid,n-1,x->>'alt',x->>'slot' FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY a(x,n) RETURNING media_id`,
      id,
      JSON.stringify(p.images),
    );
  }
  if (changes.identifiers) {
    await tx.rows(
      "DELETE FROM product_identifiers WHERE product_id=$1 RETURNING id",
      id,
    );
    await tx.rows(
      `INSERT INTO product_identifiers(product_id,type,code,normalized,manufacturer_id,context)
 SELECT $1,x->>'type',x->>'code',x->>'normalized',(x->>'manufacturerId')::uuid,coalesce(x->>'context','') FROM jsonb_array_elements($2::jsonb) x RETURNING id`,
      id,
      JSON.stringify(
        p.identifiers.map((i) => ({ ...i, normalized: canonical(i) })),
      ),
    );
  }
  if (changes.compatibilities) {
    await tx.rows(
      "DELETE FROM product_compatibilities WHERE product_id=$1 RETURNING id",
      id,
    );
    await tx.rows(
      `INSERT INTO product_compatibilities(product_id,manufacturer_id,model,generation,variant,year_from,year_to,notes)
 SELECT $1,(x->>'manufacturerId')::uuid,x->>'model',coalesce(x->>'generation',''),coalesce(x->>'variant',''),(x->>'yearFrom')::int,(x->>'yearTo')::int,x->>'notes' FROM jsonb_array_elements($2::jsonb) x RETURNING id`,
      id,
      JSON.stringify(p.compatibilities),
    );
  }
}
// Only internal column maps reach this function.
async function save(tx: Store, kind: Resource, data: Data, id?: string) {
  const cols = Object.keys(data),
    params = cols.map((_, i) => "$" + (i + 1));
  const sql = id
    ? `UPDATE ${tables[kind]} SET ${cols.map((k, i) => k + "=" + params[i]).join(",")},updated_at=clock_timestamp(),version=version+1 WHERE id=$${cols.length + 1}`
    : `INSERT INTO ${tables[kind]} (${cols.join(",")}) VALUES(${params.join(",")})`;
  const row = await tx.one<{ id: string }>(
    sql + " RETURNING id",
    ...Object.values(data),
    ...(id ? [id] : []),
  );
  if (!row) throw new NotFoundError();
  return row.id;
}
const children = {
  identifiers: "product_identifier",
  attributes: "product_attribute",
  compatibilities: "product_compatibility",
} as const;
export async function edit(
  store: Store,
  a: Actor,
  requestId: string,
  kind: Resource,
  action: Action,
  body: Data,
  id?: string,
) {
  try {
    return await store.atomic(async (tx) => {
      await authorize(tx, a, "catalog.manage", true);
      // Serialize tree and definition changes against edits, allow independent product writes.
      await tx.rows(
        kind === "product"
          ? "SELECT pg_advisory_xact_lock_shared(2026122304)"
          : "SELECT pg_advisory_xact_lock(2026122304)",
      );
      if (id)
        await tx.rows(
          "SELECT id FROM " + tables[kind] + " WHERE id=$1 FOR UPDATE",
          id,
        );
      const old = id ? await detail(tx, kind, id) : undefined;
      const { version, ...changes } = body;
      if (old && (old.archivedAt || old.version !== version))
        throw new ConflictError();
      const input: Data = { ...old };
      for (const k of [
        "id",
        "version",
        "createdAt",
        "updatedAt",
        "archivedAt",
        "status",
        "brandName",
        "categoryName",
      ])
        delete input[k];
      const merged = { ...input, ...changes };
      let data: Data, p: Product | undefined;
      if (action === "archived" && old) data = await archive(tx, kind, old);
      else if (action === "unpublished")
        data = { status: "DRAFT", publish_at: null };
      else if (kind === "product") {
        const parsed = schemas.product.safeParse(merged);
        if (!parsed.success) throw new ValidationError();
        p = parsed.data;
        data = await productData(
          tx,
          p,
          action === "published" || old?.status === "PUBLISHED",
        );
      } else data = await referenceData(tx, kind, merged, old);
      if (!id && kind !== "product_attribute") {
        const key = slug.safeParse(merged.slug ?? merged.name);
        if (
          !key.success ||
          (kind === "product" &&
            ["brands", "categories", "attributes"].includes(key.data))
        )
          throw new ValidationError();
        data.slug = key.data;
      }
      const saved = await save(tx, kind, data, id);
      if (
        kind === "category" &&
        (await tx.one(`WITH RECURSIVE tree AS (
 SELECT id,1 d FROM product_categories WHERE parent_id IS NULL UNION ALL SELECT c.id,t.d+1 FROM product_categories c JOIN tree t ON c.parent_id=t.id WHERE t.d<4)
 SELECT id FROM product_categories c WHERE NOT EXISTS(SELECT FROM tree WHERE id=c.id) LIMIT 1`))
      )
        throw new ValidationError();
      if (p) await collections(tx, saved, p, changes);
      const after = await detail(tx, kind, saved);
      const trace = { actor: a.admin, requestId };
      await AuditService.record(tx, trace, {
        resource: kind,
        id: saved,
        action: `${kind}.${action}`,
        before: old,
        after,
        fields: Object.keys(changes),
      });
      if (p)
        for (const [key, resource] of Object.entries(children)) {
          if (
            changes[key] === undefined &&
            !(key === "compatibilities" && changes.fitment)
          )
            continue;
          const count = (row: Data) => ({
            version: row.version,
            count: Object.keys(row[key] as object).length,
          });
          await AuditService.record(tx, trace, {
            resource,
            id: saved,
            action: `${resource}.updated`,
            before: old ? count(old) : undefined,
            after: count(after),
            fields: [key],
          });
        }
      return after;
    });
  } catch (e) {
    if (e instanceof UniqueConstraintError) throw new ConflictError();
    throw e;
  }
}

export async function seedReference(
  tx: Store,
  kind: "brand" | "category" | "product",
  input: Data,
) {
  const p = kind === "product" ? schemas.product.parse(input) : undefined;
  const data =
    kind === "product"
      ? await productData(tx, p!, false)
      : await referenceData(tx, kind, input);
  const id = await save(tx, kind, { ...data, slug: slug.parse(input.slug) });
  if (p) await collections(tx, id, p, input);
  return id;
}
