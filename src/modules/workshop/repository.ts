import type { Store } from "../identity/store.js";
import type { Kind, Content, Image, Query } from "./schema.js";
export type Entry = {
  id: string;
  kind: Kind;
  slug: string | null;
  section_key: string | null;
  placement: string | null;
  content: Content;
  images: Image[];
  featured: boolean;
  priority: number;
  display_order: number;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  version: number;
  publish_at: Date | null;
  unpublish_at: Date | null;
  archived_at: Date | null;
  created_at: Date;
  updated_at: Date;
};
const visible = `e.status='PUBLISHED' AND e.archived_at IS NULL AND e.publish_at<=now()
 AND (e.unpublish_at IS NULL OR now()<e.unpublish_at)
 AND (e.kind='cms' OR EXISTS(
 SELECT FROM workshop_images r JOIN media_assets m ON m.id=r.media_id
 WHERE r.entry_id=e.id AND r.slot=CASE e.kind WHEN 'service' THEN 'primary' WHEN 'banner' THEN 'desktop' WHEN 'gallery' THEN 'cover' END
 AND m.status='available' AND m.visibility='public' AND m.purpose=e.kind))`;
type Select = {
  admin?: boolean;
  id?: string;
  handle?: string;
  home?: boolean;
  lock?: boolean;
};
export function find(store: Store, kind: Kind, q: Query, options: Select = {}) {
  const { admin = false, id, handle, home = false, lock = false } = options;
  const available = admin
    ? "TRUE"
    : "m.status='available' AND m.visibility='public' AND (e.kind='cms' OR m.purpose=e.kind)";
  return store.rows<Entry>(
    `SELECT e.*,
 COALESCE((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('slot',i.slot,'alt',i.alt,'stage',i.stage,'mediaId',i.media_id)) ORDER BY i.position)
 FROM workshop_images i JOIN media_assets m ON m.id=i.media_id WHERE i.entry_id=e.id AND (${available})), '[]'::jsonb) AS images
 FROM workshop_entries e WHERE e.kind=$1 AND (${admin ? "TRUE" : visible})
 AND ($2::uuid IS NULL OR e.id=$2) AND ($3::text IS NULL OR coalesce(e.slug,e.section_key)=$3)
 AND ($4::text IS NULL OR e.status=$4) AND ($5::boolean IS NULL OR e.featured=$5)
 AND ($6::text IS NULL OR e.placement=$6)
 AND ($7::text IS NULL OR strpos(lower(concat_ws(' ',e.content->>'name',e.content->>'title',e.content->>'description',e.content->>'category',e.content->>'summary')),lower($7))>0)
 AND (NOT $8::boolean OR e.placement IN ('HOME_HERO','HOME_SECONDARY'))
 ORDER BY e.priority DESC,e.display_order,e.id LIMIT $9 OFFSET $10 ${lock ? "FOR UPDATE OF e" : ""}`,
    kind,
    id ?? null,
    handle ?? null,
    admin ? (q.status ?? null) : null,
    q.featured ?? null,
    q.placement ?? null,
    q.q ?? null,
    home && kind === "banner",
    q.pageSize,
    (q.page - 1) * q.pageSize,
  );
}
export function editorial(row: Entry) {
  return {
    content: row.content,
    images: row.images,
    order: row.display_order,
    priority: row.priority,
    featured: row.featured,
    publishAt: row.publish_at?.toISOString() ?? null,
    unpublishAt: row.unpublish_at?.toISOString() ?? null,
    ...(row.slug ? { slug: row.slug } : {}),
    ...(row.section_key ? { key: row.section_key } : {}),
    ...(row.placement ? { placement: row.placement } : {}),
  };
}
export function adminDTO(row: Entry) {
  return {
    ...editorial(row),
    id: row.id,
    status: row.status,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at,
  };
}
