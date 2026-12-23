import type { z } from "zod";
import type { Store } from "../identity/store.js";
import { canonical, normalize } from "../catalog/schema.js";
import type { candidate } from "./schema.js";
import { recordDemand } from "./analytics.js";

// Only fixed SQL fragments are interpolated. Terms are always bound.
function source(
  kind: string,
  from: string,
  name: string,
  document = name,
  code = "NULL::text",
  exact = "false",
) {
  const title = "commercial_norm(" + name + ")";
  const vector = "to_tsvector('simple',commercial_norm(" + document + "))";
  const grams = "commercial_grams(" + title + ")";
  return `SELECT '${kind}' kind,x.id,x.slug,${name} title,${code} code,
 CASE WHEN ${exact} THEN 1000 WHEN ${title}=t.term THEN 800
 WHEN starts_with(${title},t.term) THEN 700
 WHEN strpos(${title},t.term)>0 THEN 600
 WHEN ${vector} @@ t.query THEN 500+ts_rank(${vector},t.query)
 ELSE 300*(SELECT count(*) FROM unnest(t.grams) g WHERE g=ANY(${grams}))::numeric/cardinality(t.grams) END - t.penalty score
 FROM terms t CROSS JOIN ${from}
 WHERE (${exact} OR ${vector} @@ t.query OR strpos(${title},t.term)>0 OR
 (length(t.term)>=4 AND ${grams} && t.grams))`;
}
const suggestions = [
  source(
    "brand",
    "(SELECT * FROM brands WHERE archived_at IS NULL AND (classification IN ('PRODUCT','BOTH') OR id IN (SELECT m.brand_id FROM visible_motorcycles l JOIN motorcycle_models m ON m.id=l.model_id))) x",
    "x.name",
  ),
  source(
    "model",
    "(SELECT * FROM motorcycle_models WHERE id IN (SELECT model_id FROM visible_motorcycles)) x",
    "x.name",
    "x.name||' '||coalesce(x.variant,'')",
  ),
];
const all = [
  ...suggestions,
  source("category", "visible_product_categories x", "x.name"),
  source(
    "service",
    "(SELECT * FROM visible_workshop WHERE kind='service') x",
    "x.content->>'name'",
    "(x.content->>'name')||' '||coalesce(x.content->>'summary','')",
  ),
  source(
    "product",
    "visible_products x",
    "x.name",
    "x.name||' '||x.summary",
    "x.sku",
    `x.sku=upper(t.term) OR EXISTS(SELECT FROM product_identifiers i WHERE i.product_id=x.id AND (i.normalized=upper(replace(replace(t.term,'-',''),' ','')) OR (i.type IN ('EAN','UPC') AND t.term ~ '^[0-9]{8,13}$' AND i.normalized=lpad(t.term,14,'0'))))`,
  ),
  source(
    "motorcycle",
    "visible_motorcycles x",
    "x.title",
    "x.title||' '||(x.details->>'summary')",
    "x.code",
    "x.code=upper(t.term)",
  ),
];
export async function searchFor(
  tx: Store,
  q: { q: string; page: number; pageSize: number },
  suggest = false,
) {
  const items = await tx.rows(
    `WITH terms AS (
 SELECT term,plainto_tsquery('simple',term) query,commercial_grams(term) grams,penalty FROM
 (SELECT commercial_norm($1) term,0 penalty UNION ALL SELECT replacement,40 FROM search_synonyms WHERE term=commercial_norm($1) AND status='PUBLISHED') variants),
 matches AS (${(suggest ? suggestions : all).join(" UNION ALL ")}),
 ranked AS (SELECT kind,id,slug,title,code,max(score) score FROM matches WHERE score>=120 GROUP BY 1,2,3,4,5 ORDER BY score DESC,kind,id LIMIT $2 OFFSET $3)
 SELECT r.kind,r.id,r.slug,r.title,r.code,c.price,c.currency,c.effective_price::text AS "effectivePrice",c.saving,c.promotion,c.availability,c.cover AS "mediaId"
 FROM ranked r ${suggest ? "LEFT JOIN commercial_cards c ON false" : "LEFT JOIN commercial_cards c ON c.kind=r.kind AND c.id=r.id"}
 ORDER BY r.score DESC,r.kind,r.id`,
    q.q,
    q.pageSize,
    (q.page - 1) * q.pageSize,
  );
  if (!suggest && !items.length && q.page === 1) await recordDemand(tx, q.q);
  return { page: q.page, pageSize: q.pageSize, items };
}
export function duplicates(tx: Store, input: z.infer<typeof candidate>) {
  const ids = input.identifiers.map((i) => ({
    ...i,
    normalized: canonical(i),
  }));
  return tx.rows(
    `WITH candidates AS(
 SELECT p.id,p.name,p.sku,p.brand_id=$2::uuid AS brand,coalesce(p.sku=$1,false) AS sku_match,
 coalesce(commercial_norm(p.name)=commercial_norm($3),false) AS name_match,
 coalesce(length($3)>=4 AND commercial_grams(commercial_norm(p.name)) && commercial_grams(commercial_norm($3)) AND
 (SELECT count(*) FROM unnest(commercial_grams(commercial_norm($3))) g WHERE g=ANY(commercial_grams(commercial_norm(p.name))))*2>=cardinality(commercial_grams(commercial_norm($3))),false) AS name_similar,
 EXISTS(SELECT FROM product_images i JOIN media_assets a ON i.media_id=a.id JOIN media_assets b ON a.checksum=b.checksum
 WHERE i.product_id=p.id AND b.id=ANY($4::uuid[]) AND b.purpose='product' AND b.status='available' AND b.visibility='public') image,
 coalesce((SELECT max(CASE WHEN (j.type IN ('EAN','UPC') AND v->>'type' IN ('EAN','UPC')) OR
 (j.type=v->>'type' AND j.manufacturer_id=(v->>'manufacturerId')::uuid AND j.context=coalesce(v->>'context','')) THEN 2 ELSE 1 END)
 FROM product_identifiers j JOIN jsonb_array_elements($5::jsonb) v ON j.normalized=v->>'normalized' WHERE j.product_id=p.id),0) identifier
 FROM products p WHERE p.id IS DISTINCT FROM $6::uuid)
 SELECT id,name,sku,sku_match AS "skuMatch",coalesce(brand,false) AS "brandMatch",name_match AS "nameMatch",name_similar AS similar,image,identifier>0 AS "identifierMatch",
 CASE WHEN sku_match OR identifier=2 THEN 'CONFIRMED' ELSE 'PROBABLE' END confidence FROM candidates
 WHERE sku_match OR identifier>0 OR image OR name_match OR (name_similar AND brand)
 ORDER BY confidence,brand DESC NULLS LAST,id LIMIT 20`,
    input.sku ?? null,
    input.brandId ?? null,
    input.name ? normalize(input.name) : null,
    input.mediaIds,
    JSON.stringify(ids),
    input.excludeId ?? null,
  );
}
