import { UniqueConstraintError } from "sequelize";
import type { z } from "zod";
import {
  ValidationError,
  NotFoundError,
  ConflictError,
} from "../../shared/errors/http.js";
import { AuditService } from "../audit/audit.service.js";
import { authorize } from "../identity/accounts.js";
import type { Actor } from "../identity/sessions.js";
import type { Store } from "../identity/store.js";
import { schemas, promotion, synonym, policy, type Kind } from "./schema.js";
type Data = Record<string, unknown>;
const tables = {
  promotion: "promotions",
  synonym: "search_synonyms",
  featured_policy: "featured_policies",
};
const fields = {
  promotion: `name,description,discount_type AS "discountType",value::text,currency,starts_at AS "startsAt",ends_at AS "endsAt",priority,product_id AS "productId",motorcycle_id AS "motorcycleId",category_id AS "categoryId",product_brand_id AS "productBrandId",motorcycle_brand_id AS "motorcycleBrandId",banner_id AS "bannerId"`,
  synonym: "term,replacement",
  featured_policy: "config",
};
export type Action =
  "created" | "updated" | "published" | "unpublished" | "archived";
export const permissions = {
  promotion: "promotion.manage",
  synonym: "search.manage",
  featured_policy: "promotion.manage",
};
export async function records(
  tx: Store,
  kind: Kind,
  q: { page: number; pageSize: number },
  id?: string,
  lock = false,
) {
  const rows = await tx.rows<Data>(
    `SELECT id,status,version,archived_at AS "archivedAt",created_at AS "createdAt",updated_at AS "updatedAt",${fields[kind]} FROM ${tables[kind]}
 WHERE ($1::uuid IS NULL OR id=$1) ORDER BY created_at DESC,id LIMIT $2 OFFSET $3 ${lock ? "FOR UPDATE" : ""}`,
    id ?? null,
    q.pageSize,
    (q.page - 1) * q.pageSize,
  );
  if (id && !rows.length) throw new NotFoundError();
  for (const row of rows) {
    if (kind === "featured_policy") {
      Object.assign(row, row.config);
      delete row.config;
    }
    for (const k of ["startsAt", "endsAt"])
      if (row[k] instanceof Date) row[k] = row[k].toISOString();
  }
  return rows;
}
async function validateScope(tx: Store, p: z.infer<typeof promotion>) {
  if (
    p.bannerId &&
    !(await tx.one(
      "SELECT id FROM workshop_entries WHERE id=$1 AND kind='banner' AND archived_at IS NULL FOR SHARE",
      p.bannerId,
    ))
  )
    throw new ValidationError();
  if (p.productId || p.motorcycleId) {
    const table = p.productId ? "products" : "motorcycle_listings";
    if (
      !(await tx.one(
        `SELECT id FROM ${table} WHERE id=$1 AND archived_at IS NULL AND price IS NOT NULL
 AND CASE WHEN $2::text IS NULL THEN round(price*$3::numeric/100,2) BETWEEN 0.01 AND price-0.01 ELSE currency=$2 AND price>$3::numeric END FOR SHARE`,
        p.productId ?? p.motorcycleId,
        p.currency,
        p.value,
      ))
    )
      throw new ValidationError();
  } else if (p.categoryId) {
    if (
      !(await tx.one(
        "SELECT id FROM visible_product_categories WHERE id=$1",
        p.categoryId,
      ))
    )
      throw new ValidationError();
  } else if (
    !(await tx.one(
      "SELECT id FROM brands WHERE id=$1 AND classification IN ('BOTH',$2) AND archived_at IS NULL FOR SHARE",
      p.productBrandId ?? p.motorcycleBrandId,
      p.productBrandId ? "PRODUCT" : "MOTORCYCLE",
    ))
  )
    throw new ValidationError();
}
async function columns(tx: Store, kind: Kind, input: Data, check: boolean) {
  const result = schemas[kind].safeParse(input);
  if (!result.success) throw new ValidationError();
  if (kind === "featured_policy")
    return { config: JSON.stringify(policy.parse(input)) };
  if (kind === "synonym") return synonym.parse(input);
  const p = promotion.parse(input);
  if (check) await validateScope(tx, p);
  return {
    name: p.name,
    description: p.description,
    discount_type: p.discountType,
    value: p.value,
    currency: p.currency,
    starts_at: p.startsAt,
    ends_at: p.endsAt,
    priority: p.priority,
    product_id: p.productId,
    motorcycle_id: p.motorcycleId,
    category_id: p.categoryId,
    product_brand_id: p.productBrandId,
    motorcycle_brand_id: p.motorcycleBrandId,
    banner_id: p.bannerId,
  };
}
export async function edit(
  store: Store,
  actor: Actor,
  requestId: string,
  kind: Kind,
  action: Action,
  body: Data,
  id?: string,
) {
  try {
    return await store.atomic(async (tx) => {
      await authorize(tx, actor, permissions[kind], true);
      const single = { page: 1, pageSize: 1 };
      const before = id
        ? (await records(tx, kind, single, id, true))[0]
        : undefined;
      const { version, ...changes } = body;
      if (before && (before.version !== version || before.archivedAt))
        throw new ConflictError();
      const existing = { ...before };
      for (const key of [
        "id",
        "version",
        "status",
        "createdAt",
        "updatedAt",
        "archivedAt",
      ])
        delete existing[key];
      const input = { ...existing, ...changes };
      const status =
        action === "archived"
          ? "ARCHIVED"
          : action === "published"
            ? "PUBLISHED"
            : action === "unpublished"
              ? "DRAFT"
              : (before?.status ?? "DRAFT");
      const data = {
        ...(await columns(
          tx,
          kind,
          input,
          action !== "archived" && action !== "unpublished",
        )),
        status,
        archived_at: action === "archived" ? new Date() : null,
      };
      // Column names come exclusively from mappings above.
      const keys = Object.keys(data),
        params = keys.map((_, i) => "$" + (i + 1));
      const statement = id
        ? `UPDATE ${tables[kind]} SET ${keys.map((k, i) => k + "=" + params[i]).join(",")},version=version+1,updated_at=clock_timestamp() WHERE id=$${keys.length + 1}`
        : `INSERT INTO ${tables[kind]}(${keys.join(",")}) VALUES(${params.join(",")})`;
      const saved = await tx.one<{ id: string }>(
        statement + " RETURNING id",
        ...Object.values(data),
        ...(id ? [id] : []),
      );
      const [after] = await records(tx, kind, single, saved!.id);
      await AuditService.record(
        tx,
        { actor: actor.admin, requestId },
        {
          resource: kind,
          action: `${kind}.${action}`,
          id: saved!.id,
          before,
          after,
          fields: Object.keys(changes),
        },
      );
      return after;
    });
  } catch (e) {
    if (e instanceof UniqueConstraintError) throw new ConflictError();
    throw e;
  }
}
