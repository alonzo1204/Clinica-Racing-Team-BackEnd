import { UniqueConstraintError } from "sequelize";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../../shared/errors/http.js";
import { AuditService } from "../audit/audit.service.js";
import { authorize } from "../identity/accounts.js";
import type { Actor } from "../identity/sessions.js";
import type { Store } from "../identity/store.js";
import { MediaService } from "../media/media.service.js";
import { slug } from "../workshop/schema.js";
import { normalize } from "../catalog/schema.js";
import { commercialText, listing, model, type Listing } from "./schema.js";
import { detail, models, single, type Row, type ModelRow } from "./queries.js";
type Action = "created" | "updated" | "archived" | "published" | "unpublished";
type Data = Record<string, unknown>;
function handle(input: unknown) {
  const result = commercialText(240).pipe(slug).safeParse(input);
  if (!result.success || ["models", "brands", "segments"].includes(result.data))
    throw new ValidationError();
  return result.data;
}
async function saveModel(tx: Store, data: Data, old?: ModelRow) {
  if (old) {
    await tx.rows(
      `UPDATE motorcycle_models SET active=$2,specifications=$3,version=version+1,updated_at=clock_timestamp() WHERE id=$1 RETURNING id`,
      old.id,
      data.active ?? old.active,
      JSON.stringify(data.specifications ?? old.specifications),
    );
    return old.id;
  }
  const v = model.parse(data);
  if (
    !(await tx.one(
      "SELECT id FROM brands WHERE id=$1 AND archived_at IS NULL AND classification IN ('BOTH','MOTORCYCLE') FOR SHARE",
      v.brandId,
    ))
  )
    throw new ValidationError();
  const key = JSON.stringify(
    [v.name, v.generation ?? "", v.variant ?? ""].map(normalize),
  );
  // Model writes are serialized against the MP-05 brand editor and each other.
  if (
    await tx.one(
      "SELECT id FROM motorcycle_models WHERE brand_id=$1 AND identity_key=$2 AND year_from <= $4 AND year_to >= $3",
      v.brandId,
      key,
      v.yearFrom,
      v.yearTo,
    )
  )
    throw new ConflictError();
  const row = await tx.one<{ id: string }>(
    `INSERT INTO motorcycle_models(brand_id,name,slug,generation,variant,identity_key,year_from,year_to,segment,active,specifications)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    v.brandId,
    v.name,
    handle(v.slug ?? v.name),
    v.generation,
    v.variant,
    key,
    v.yearFrom,
    v.yearTo,
    v.segment,
    v.active,
    JSON.stringify(v.specifications),
  );
  return row!.id;
}
function original(r: Row): Listing {
  return {
    modelId: r.modelId,
    modelVersion: r.modelVersion,
    slug: r.slug,
    title: r.title,
    code: r.code,
    modelYear: r.modelYear,
    manufactureYear: r.manufactureYear,
    condition: r.condition,
    mileage: r.mileage,
    details: r.details,
    priceMode: r.priceMode,
    price: r.price,
    currency: r.currency,
    availability: r.availability,
    featured: r.featured,
    images: r.images,
    publishAt: r.publishAt,
    unpublishAt: r.unpublishAt,
  };
}
async function saveListing(tx: Store, data: Data, action: Action, old?: Row) {
  const result = listing.safeParse({ ...(old ? original(old) : {}), ...data });
  if (!result.success) throw new ValidationError();
  const v = result.data;
  const [ref] = await models(tx, single, v.modelId);
  if (
    !ref ||
    ref.archivedAt ||
    !ref.active ||
    v.modelYear < ref.yearFrom ||
    v.modelYear > ref.yearTo
  )
    throw new ValidationError();
  if (!old && v.modelVersion !== undefined && v.modelVersion !== ref.version)
    throw new ConflictError();
  const published = action === "published" || old?.status === "PUBLISHED";
  const start = v.publishAt ?? (published ? new Date().toISOString() : null);
  if (
    published &&
    (!v.images.some((i) => i.slot === "primary") ||
      (v.unpublishAt &&
        Date.parse(v.unpublishAt) <= Math.max(Date.now(), Date.parse(start!))))
  )
    throw new ValidationError();
  await MediaService.lockPublic(
    tx,
    v.images.map((i) => i.mediaId),
    ["motorcycle"],
  );
  const args = [
    v.title,
    v.modelYear,
    v.manufactureYear,
    v.condition,
    v.mileage,
    JSON.stringify(v.details),
    v.priceMode,
    v.price,
    v.currency,
    v.availability,
    v.featured,
    start,
    v.unpublishAt,
    published ? "PUBLISHED" : "DRAFT",
  ];
  const row = old
    ? await tx.one<{ id: string }>(
        `UPDATE motorcycle_listings SET title=$1,model_year=$2,manufacture_year=$3,condition=$4,mileage=$5,details=$6,price_mode=$7,price=$8,currency=$9,availability=$10,featured=$11,publish_at=$12,unpublish_at=$13,status=$14,updated_at=clock_timestamp(),version=version+1 WHERE id=$15 RETURNING id`,
        ...args,
        old.id,
      )
    : await tx.one<{ id: string }>(
        `INSERT INTO motorcycle_listings(title,model_year,manufacture_year,condition,mileage,details,price_mode,price,currency,availability,featured,publish_at,unpublish_at,status,model_id,model_version,specifications,slug,code)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING id`,
        ...args,
        ref.id,
        ref.version,
        JSON.stringify(ref.specifications),
        handle(v.slug ?? v.title),
        v.code,
      );
  const id = row!.id;
  if (data.images) {
    await tx.rows(
      "DELETE FROM motorcycle_images WHERE listing_id=$1 RETURNING media_id",
      id,
    );
    await tx.rows(
      `INSERT INTO motorcycle_images(listing_id,media_id,position,slot,alt)
 SELECT $1,(x->>'mediaId')::uuid,n-1,x->>'slot',x->>'alt' FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY a(x,n) RETURNING media_id`,
      id,
      JSON.stringify(v.images),
    );
  }
  return id;
}
export async function edit(
  store: Store,
  actor: Actor,
  requestId: string,
  isModel: boolean,
  action: Action,
  body: Data,
  id?: string,
) {
  try {
    return await store.atomic(async (tx) => {
      await authorize(tx, actor, "motorcycle.manage", true);
      await tx.rows(
        isModel
          ? "SELECT pg_advisory_xact_lock(2026122304)"
          : "SELECT pg_advisory_xact_lock_shared(2026122304)",
      );
      const table = isModel ? "motorcycle_models" : "motorcycle_listings";
      const resource = isModel ? "motorcycle_model" : "motorcycle_listing";
      if (id)
        await tx.rows(
          "SELECT id FROM " + table + " WHERE id=$1 FOR UPDATE",
          id,
        );
      const before = id
        ? isModel
          ? (await models(tx, single, id))[0]
          : await detail(tx, id)
        : undefined;
      if (id && !before) throw new NotFoundError();
      const { version, ...changes } = body;
      if (before && (before.archivedAt || before.version !== version))
        throw new ConflictError();
      let saved: string;
      if (id && (action === "archived" || action === "unpublished")) {
        const state =
          action === "unpublished"
            ? "status='DRAFT',publish_at=NULL"
            : isModel
              ? "active=false,archived_at=clock_timestamp()"
              : "status='ARCHIVED',archived_at=clock_timestamp()";
        await tx.rows(
          `UPDATE ${table} SET ${state},updated_at=clock_timestamp(),version=version+1 WHERE id=$1 RETURNING id`,
          id,
        );
        saved = id;
      } else
        saved = isModel
          ? await saveModel(tx, changes, before as ModelRow | undefined)
          : await saveListing(tx, changes, action, before as Row | undefined);
      const after = isModel
        ? (await models(tx, single, saved))[0]
        : await detail(tx, saved);
      await AuditService.record(
        tx,
        { actor: actor.admin, requestId },
        {
          resource,
          id: saved,
          action: `${resource}.${action}`,
          fields: Object.keys(changes),
          before,
          after,
        },
      );
      return after;
    });
  } catch (e) {
    if (e instanceof UniqueConstraintError) throw new ConflictError();
    throw e;
  }
}

export async function seedMotorcycle(tx: Store, isModel: boolean, input: Data) {
  return isModel ? saveModel(tx, input) : saveListing(tx, input, "created");
}
