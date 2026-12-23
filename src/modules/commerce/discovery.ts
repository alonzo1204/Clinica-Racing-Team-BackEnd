import type { Store } from "../identity/store.js";
import { NotFoundError } from "../../shared/errors/http.js";
import { policy } from "./schema.js";
export const card = `c.kind,c.id,c.slug,c.title,c.code,c.price,c.currency,c.effective_price::text AS "effectivePrice",c.saving,c.promotion,c.availability,c.cover AS "mediaId"`;
export async function featured(tx: Store) {
  const row = await tx.one(
    "SELECT config FROM featured_policies WHERE status='PUBLISHED'",
  );
  const p = policy.parse(row?.config ?? { mode: "HYBRID" });
  return tx.rows(
    `WITH hits AS (
 SELECT coalesce(product_id,motorcycle_id) id,CASE WHEN product_id IS NULL THEN 'motorcycle' ELSE 'product' END kind,sum(total) n
 FROM commercial_daily WHERE day>=(now() AT TIME ZONE 'UTC')::date-6 AND event_type IN ('PRODUCT_VIEW','MOTORCYCLE_VIEW') GROUP BY 1,2)
 SELECT ${card} FROM commercial_cards c LEFT JOIN hits h ON h.id=c.id AND h.kind=c.kind
 WHERE c.availability='AVAILABLE' AND ($1<>'MANUAL' OR c.featured)
 ORDER BY (CASE WHEN $1<>'AUTOMATIC' AND c.featured THEN $2::int ELSE 0 END
 + CASE WHEN c.created_at>=now()-interval '30 days' THEN $3::int ELSE 0 END
 + CASE WHEN c.promotion IS NOT NULL THEN $4::int ELSE 0 END
 + least(coalesce(h.n,0),100)*$5::numeric/100) DESC,c.created_at DESC,c.kind,c.id LIMIT $6`,
    p.mode,
    p.manual,
    p.novelty,
    p.promotion,
    p.interest,
    p.limit,
  );
}
export async function related(
  tx: Store,
  kind: string,
  slug: string,
  limit: number,
) {
  const result = await tx.one(
    `WITH source AS (SELECT * FROM commercial_cards WHERE kind=$1 AND slug=$2)
 SELECT coalesce(jsonb_agg(item ORDER BY points DESC,uid) FILTER(WHERE uid IS NOT NULL),'[]') items FROM source s LEFT JOIN LATERAL(
 SELECT jsonb_build_object('kind',c.kind,'id',c.id,'title',c.title,'slug',c.slug,'code',c.code,'mediaId',c.cover,'price',c.price,'currency',c.currency,'effectivePrice',c.effective_price::text,'saving',c.saving,'promotion',c.promotion,'availability',c.availability) item,c.id uid,
 (CASE WHEN c.category_id=s.category_id OR c.segment=s.segment THEN 4 ELSE 0 END+
 CASE WHEN c.brand_id=s.brand_id THEN 2 ELSE 0 END+
 CASE WHEN c.condition=s.condition THEN 1 ELSE 0 END+
 CASE WHEN c.currency=s.currency AND c.effective_price BETWEEN s.effective_price*0.75 AND s.effective_price*1.25 THEN 1 ELSE 0 END) points
 FROM commercial_cards c WHERE c.kind=s.kind AND c.id<>s.id AND c.availability='AVAILABLE'
 AND (c.category_id=s.category_id OR c.segment=s.segment OR c.brand_id=s.brand_id OR c.condition=s.condition OR (c.currency=s.currency AND c.effective_price BETWEEN s.effective_price*0.75 AND s.effective_price*1.25))
 ORDER BY points DESC,c.id LIMIT $3) candidates ON true GROUP BY s.id`,
    kind,
    slug,
    limit,
  );
  if (!result) throw new NotFoundError();
  return result;
}
export function campaigns(tx: Store, page: number, size: number) {
  return tx.rows(
    `SELECT DISTINCT p.id,p.name,p.description,p.discount_type AS "discountType",p.value::text,p.currency,p.starts_at AS "startsAt",p.ends_at AS "endsAt"
 FROM active_promotions p JOIN commercial_cards c ON c.promotion->>'id'=p.id::text ORDER BY "endsAt",id LIMIT $1 OFFSET $2`,
    size,
    (page - 1) * size,
  );
}
