import type { Store } from "../identity/store.js";
import { NotFoundError } from "../../shared/errors/http.js";
import type { EventData, PrizeData, Query, State, Terms } from "./schema.js";
export const clock = { now: () => new Date() };
type Metadata = {
  id: string;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
};
export type EventRow = EventData &
  Metadata & {
    slug: string;
    state: State;
    effectiveState: State;
    eligible: boolean;
    visible: boolean;
    ready: boolean;
    currentTermsId: string | null;
    published: boolean;
    lastAction: string | null;
  };
export type PrizeRow = PrizeData &
  Metadata & { eventId: string; active: boolean };
export type TermsRow = Omit<Terms, "eventVersion"> & {
  id: string;
  version: number;
  eventId: string;
  createdAt: Date;
  createdBy: string;
  publishedAt: Date | null;
  publishedBy: string | null;
  contentHash: string;
  status: "DRAFT" | "PUBLISHED";
};
export const single = { page: 1, pageSize: 1 };
const metadata =
  'x.id,x.version,x.created_at AS "createdAt",x.updated_at AS "updatedAt",x.archived_at AS "archivedAt"';
function images(kind: "event" | "prize", admin: boolean) {
  const purpose = kind === "event" ? "raffle" : "prize";
  return `coalesce((SELECT jsonb_agg(jsonb_build_object('slot',i.slot,'alt',i.alt,'mediaId',i.media_id) ORDER BY i.position)
 FROM raffle_${kind}_images i JOIN media_assets m ON m.id=i.media_id WHERE i.owner_id=x.id
 ${admin ? "" : "AND m.visibility='public' AND m.status='available' AND m.purpose='" + purpose + "'"}),'[]') images`;
}
export async function events(
  tx: Store,
  q: Query,
  at: Date,
  admin: boolean,
  id?: string,
  slug?: string,
) {
  const rows = await tx.rows<EventRow>(
    `SELECT ${metadata},x.code,x.slug,x.name,x.summary,x.description,x.seo,x.stream_url AS "streamUrl",x.featured,
 x.unit_price::text AS "unitPrice",x.currency,x.capacity,x.publish_at AS "publishAt",x.opens_at AS "opensAt",x.closes_at AS "closesAt",x.draw_at AS "drawAt",x.time_zone AS "timeZone",
 x.ticket_mode AS "ticketMode",x.number_from AS "numberFrom",x.number_to AS "numberTo",x.ticket_width AS "ticketWidth",x.block_size AS "blockSize",x.refill_threshold AS "refillThreshold",x.winner_mode AS "winnerMode",
 x.published,x.current_terms_id AS "currentTermsId",x.state,x.last_action AS "lastAction",s.effective_state AS "effectiveState",s.eligible,s.visible,s.ready,${images("event", admin)}
 FROM raffle_events x JOIN raffle_status($1) s ON s.event_id=x.id
 WHERE (${admin ? "TRUE" : "s.visible"}) AND ($2::uuid IS NULL OR x.id=$2) AND ($3::text IS NULL OR x.slug=$3)
 AND ($4::text IS NULL OR ${admin ? "x.state" : "s.effective_state"}=$4) AND ($5::boolean IS NULL OR x.featured=$5)
 ORDER BY x.publish_at DESC,x.id LIMIT $6 OFFSET $7`,
    at,
    id ?? null,
    slug ?? null,
    q.state ?? null,
    q.featured ?? null,
    q.pageSize,
    (q.page - 1) * q.pageSize,
  );
  for (const row of rows)
    for (const key of ["publishAt", "opensAt", "closesAt", "drawAt"] as const) {
      const value: unknown = row[key];
      if (value instanceof Date) row[key] = value.toISOString();
    }
  if ((id || slug) && !rows.length) throw new NotFoundError();
  return rows;
}
export async function eventById(tx: Store, id: string, at: Date) {
  return (await events(tx, single, at, true, id))[0]!;
}
export async function prizes(
  tx: Store,
  eventId: string,
  q: Query,
  admin: boolean,
  id?: string,
) {
  const rows = await tx.rows<PrizeRow>(
    `SELECT ${metadata},x.event_id AS "eventId",x.name,x.description,x.position,x.delivery_conditions AS "deliveryConditions",
 x.reference_value::text AS "referenceValue",x.currency,x.archived_at IS NULL AS active,${images("prize", admin)}
 FROM raffle_prizes x WHERE x.event_id=$1 AND ($2::uuid IS NULL OR x.id=$2) ${admin ? "" : "AND x.archived_at IS NULL"}
 ORDER BY x.position,x.id LIMIT $3 OFFSET $4`,
    eventId,
    id ?? null,
    q.pageSize,
    (q.page - 1) * q.pageSize,
  );
  if (id && !rows.length) throw new NotFoundError();
  return rows;
}
export async function termsRows(
  tx: Store,
  eventId: string,
  q: Query,
  id?: string,
) {
  const rows = await tx.rows<TermsRow>(
    `SELECT id,event_id AS "eventId",version,title,content,content_hash AS "contentHash",created_at AS "createdAt",created_by AS "createdBy",
 published_at AS "publishedAt",published_by AS "publishedBy",CASE WHEN published_at IS NULL THEN 'DRAFT' ELSE 'PUBLISHED' END status
 FROM raffle_terms_versions WHERE event_id=$1 AND ($2::uuid IS NULL OR id=$2) ORDER BY version DESC LIMIT $3 OFFSET $4`,
    eventId,
    id ?? null,
    q.pageSize,
    (q.page - 1) * q.pageSize,
  );
  if (id && !rows.length) throw new NotFoundError();
  return rows;
}
export function publicDTO(e: EventRow, statusOnly = false) {
  const status = {
    id: e.id,
    slug: e.slug,
    state: e.state,
    effectiveState: e.effectiveState,
    eligible: e.eligible,
    publishAt: e.publishAt,
    opensAt: e.opensAt,
    closesAt: e.closesAt,
    drawAt: e.drawAt,
    timeZone: e.timeZone,
  };
  return statusOnly
    ? status
    : {
        ...status,
        code: e.code,
        name: e.name,
        summary: e.summary,
        description: e.description,
        featured: e.featured,
        unitPrice: e.unitPrice,
        currency: e.currency,
        capacity: e.capacity,
        winnerMode: e.winnerMode,
        images: e.images,
        seo: e.seo,
        streamUrl: e.streamUrl,
        currentTermsId: e.currentTermsId,
      };
}
export async function publicRead(
  store: Store,
  q: Query,
  slug?: string,
  section?: string,
) {
  return store.atomic(async (tx) => {
    await tx.db.query(
      "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      { transaction: tx.transaction },
    );
    const at = clock.now();
    const rows = await events(
      tx,
      slug ? single : q,
      at,
      false,
      undefined,
      slug,
    );
    const serverTime = at.toISOString();
    if (!slug)
      return {
        serverTime,
        ...pagination(q),
        items: rows.map((e) => publicDTO(e)),
      };
    const e = rows[0]!;
    if (section === "terms") {
      const t = (await termsRows(tx, e.id, single, e.currentTermsId!))[0]!;
      return {
        id: t.id,
        version: t.version,
        title: t.title,
        content: t.content,
        contentHash: t.contentHash,
        publishedAt: t.publishedAt,
      };
    }
    if (section === "prizes") {
      const items = (await prizes(tx, e.id, q, false)).map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        position: p.position,
        referenceValue: p.referenceValue,
        currency: p.currency,
        deliveryConditions: p.deliveryConditions,
        images: p.images,
      }));
      return { ...pagination(q), items };
    }
    return { serverTime, ...publicDTO(e, section === "status") };
  });
}
export function pagination(q: Query) {
  return { page: q.page, pageSize: q.pageSize };
}
