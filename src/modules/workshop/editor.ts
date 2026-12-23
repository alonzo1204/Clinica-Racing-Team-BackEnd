import { UniqueConstraintError } from "sequelize";
import type { Config } from "../../config/env.js";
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
import { adminDTO, editorial, find, type Entry } from "./repository.js";
import {
  schema,
  slug,
  requiredSlot,
  purposes,
  type Action,
  type Kind,
  type Image,
} from "./schema.js";
export async function getEntry(
  tx: Store,
  kind: Kind,
  id: string,
  lock = false,
) {
  const [row] = await find(
    tx,
    kind,
    { page: 1, pageSize: 1 },
    { admin: true, id, lock },
  );
  if (!row) throw new NotFoundError();
  return row;
}
function snapshot(row: Entry) {
  return {
    version: row.version,
    status: row.status,
    order: row.display_order,
    priority: row.priority,
    featured: row.featured,
    publishAt: row.publish_at?.toISOString() ?? null,
    unpublishAt: row.unpublish_at?.toISOString() ?? null,
    images: row.images.map((i) => ({
      mediaId: i.mediaId,
      slot: i.slot,
      stage: i.stage,
    })),
  };
}
async function replaceImages(tx: Store, id: string, images: Image[]) {
  await tx.rows(
    "DELETE FROM workshop_images WHERE entry_id=$1 RETURNING media_id",
    id,
  );
  if (images.length)
    await tx.rows(
      `INSERT INTO workshop_images(entry_id,media_id,position,alt,slot,stage)
 SELECT $1,(item->>'mediaId')::uuid,ord-1,item->>'alt',item->>'slot',item->>'stage'
 FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY AS x(item,ord) RETURNING media_id`,
      id,
      JSON.stringify(images),
    );
}
type Command = {
  kind: Kind;
  action: Action;
  id?: string;
  body: Record<string, unknown>;
};
export async function edit(
  store: Store,
  c: Config,
  actor: Actor,
  requestId: string,
  { kind, action, id, body }: Command,
) {
  try {
    return await store.atomic(async (tx) => {
      await authorize(tx, actor, kind + ".manage", true);
      const old = id ? await getEntry(tx, kind, id, true) : undefined;
      const { version, ...input } = body;
      if (old && (old.version !== version || old.status === "ARCHIVED"))
        throw new ConflictError();
      if (
        (action === "published" && old?.status !== "DRAFT") ||
        (action === "unpublished" && old?.status !== "PUBLISHED")
      )
        throw new ConflictError();
      const retiring = action === "archived" || action === "unpublished";
      const parsed = schema(kind, c.CMS_HTTPS_ORIGINS, retiring).safeParse(
        old ? { ...editorial(old), ...input } : input,
      );
      if (!parsed.success) throw new ValidationError();
      const data = parsed.data;
      if ((kind === "service" || kind === "gallery") && !data.slug) {
        const generated = slug.safeParse(
          "name" in data.content ? data.content.name : data.content.title,
        );
        if (!generated.success) throw new ValidationError();
        data.slug = generated.data;
      }
      const status =
        action === "published"
          ? "PUBLISHED"
          : action === "archived"
            ? "ARCHIVED"
            : action === "updated"
              ? old?.status
              : "DRAFT";
      if (status === "PUBLISHED") {
        const slot = requiredSlot[kind];
        if (slot && !data.images.some((i) => i.slot === slot))
          throw new ValidationError();
        if (!data.publishAt) data.publishAt = new Date().toISOString();
        if (
          data.unpublishAt &&
          Date.parse(data.unpublishAt) <= Date.parse(data.publishAt)
        )
          throw new ValidationError();
      }
      if (!retiring)
        await MediaService.lockPublic(
          tx,
          data.images.map((i) => i.mediaId),
          purposes[kind],
        );
      const values = [
        JSON.stringify(data.content),
        data.order,
        data.priority,
        data.featured,
        data.placement ?? null,
        data.publishAt,
        data.unpublishAt,
        actor.admin,
      ];
      const saved = old
        ? await tx.one<{ id: string }>(
            `UPDATE workshop_entries SET content=$1,display_order=$2,priority=$3,featured=$4,placement=$5,publish_at=$6,unpublish_at=$7,updated_by=$8,
 status=$9,archived_at=CASE WHEN $9='ARCHIVED' THEN clock_timestamp() END,updated_at=clock_timestamp(),version=version+1
 WHERE id=$10 AND version=$11 RETURNING id`,
            ...values,
            status,
            old.id,
            version,
          )
        : await tx.one<{ id: string }>(
            `INSERT INTO workshop_entries(content,display_order,priority,featured,placement,publish_at,unpublish_at,created_by,updated_by,kind,slug,section_key)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8,$9,$10,$11) RETURNING id`,
            ...values,
            kind,
            data.slug ?? null,
            data.key ?? null,
          );
      if (!saved) throw new ConflictError();
      if (!old || input.images !== undefined)
        await replaceImages(tx, saved.id, data.images);
      const next = await getEntry(tx, kind, saved.id);
      const fields = Object.keys(input);
      if (input.content) fields.push(...Object.keys(data.content));
      await AuditService.record(
        tx,
        { actor: actor.admin, requestId },
        {
          resource: kind,
          id: saved.id,
          action: `${kind}.${action}`,
          before: old ? snapshot(old) : undefined,
          after: snapshot(next),
          fields,
        },
      );
      return adminDTO(next);
    });
  } catch (e) {
    if (e instanceof UniqueConstraintError) throw new ConflictError();
    throw e;
  }
}
