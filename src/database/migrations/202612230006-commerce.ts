import type { QueryInterface } from "sequelize";
type Migration = { context: QueryInterface };
const editorial = `id uuid PRIMARY KEY DEFAULT gen_random_uuid(),version int NOT NULL DEFAULT 1 CHECK(version>0),
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','PUBLISHED','ARCHIVED')),
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),archived_at timestamptz,
 CHECK((status='ARCHIVED')=(archived_at IS NOT NULL))`;
export async function up({ context }: Migration) {
  const db = context.sequelize;
  await db.transaction(async (transaction) => {
    await db.query(
      `
 CREATE TABLE promotions(
 ${editorial},name text NOT NULL,description text,discount_type text NOT NULL,value numeric(14,2) NOT NULL CHECK(value>0),
 currency char(3),CHECK((discount_type='PERCENTAGE' AND value<100 AND currency IS NULL) OR
 (discount_type='FIXED_AMOUNT' AND currency IS NOT NULL AND currency ~ '^[A-Z]{3}$')),
 starts_at timestamptz NOT NULL,ends_at timestamptz NOT NULL,CHECK(starts_at<ends_at),priority int NOT NULL CHECK(priority BETWEEN 0 AND 1000),
 product_id uuid REFERENCES products,motorcycle_id uuid REFERENCES motorcycle_listings,category_id uuid REFERENCES product_categories,
 product_brand_id uuid REFERENCES brands,motorcycle_brand_id uuid REFERENCES brands,
 CHECK(num_nonnulls(product_id,motorcycle_id,category_id,product_brand_id,motorcycle_brand_id)=1),
 banner_id uuid UNIQUE REFERENCES workshop_entries);
 CREATE INDEX promotion_window ON promotions(ends_at,starts_at) WHERE status='PUBLISHED';
 CREATE TABLE search_synonyms(${editorial},term text NOT NULL,replacement text NOT NULL,CHECK(term<>replacement));
 CREATE UNIQUE INDEX live_synonym ON search_synonyms(term) WHERE status='PUBLISHED';
 CREATE TABLE featured_policies(${editorial},config jsonb NOT NULL CHECK(jsonb_typeof(config)='object'));
 CREATE UNIQUE INDEX live_featured_policy ON featured_policies(status) WHERE status='PUBLISHED';
 CREATE TABLE commercial_daily(day date NOT NULL,event_type text NOT NULL,origin text NOT NULL,
 product_id uuid REFERENCES products,motorcycle_id uuid REFERENCES motorcycle_listings,entry_id uuid REFERENCES workshop_entries,
 total bigint NOT NULL DEFAULT 1 CHECK(total>0),
 CHECK(num_nonnulls(product_id,motorcycle_id,entry_id)=CASE WHEN event_type='SEARCH' THEN 0 ELSE 1 END),
 UNIQUE NULLS NOT DISTINCT(day,event_type,origin,product_id,motorcycle_id,entry_id));
 CREATE TABLE commercial_quota(day date PRIMARY KEY,total int NOT NULL CHECK(total BETWEEN 1 AND 100000));
 CREATE TABLE commercial_dedup(event_id uuid PRIMARY KEY,expires_at timestamptz NOT NULL);
 CREATE INDEX dedup_expiry ON commercial_dedup(expires_at);
 CREATE TABLE search_demand(day date NOT NULL,term text NOT NULL CHECK(length(term)<=48),total bigint NOT NULL DEFAULT 1,last_seen timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(day,term));
 CREATE VIEW active_promotions AS SELECT * FROM promotions WHERE status='PUBLISHED' AND starts_at<=now() AND ends_at>now();
 CREATE VIEW visible_workshop AS SELECT e.* FROM workshop_entries e WHERE e.status='PUBLISHED' AND e.archived_at IS NULL AND e.publish_at<=now()
 AND (e.unpublish_at IS NULL OR now()<e.unpublish_at)
 AND (e.kind='cms' OR EXISTS(
 SELECT FROM workshop_images r JOIN media_assets m ON m.id=r.media_id
 WHERE r.entry_id=e.id AND r.slot=CASE e.kind WHEN 'service' THEN 'primary' WHEN 'banner' THEN 'desktop' WHEN 'gallery' THEN 'cover' END
 AND m.status='available' AND m.visibility='public' AND m.purpose=e.kind))
 AND (e.kind<>'banner' OR NOT EXISTS(SELECT FROM promotions p WHERE p.banner_id=e.id AND NOT(p.status='PUBLISHED' AND p.starts_at<=now() AND now()<p.ends_at)));
 CREATE VIEW visible_products AS SELECT x.* FROM products x JOIN brands b ON b.id=x.brand_id WHERE x.status='PUBLISHED' AND x.archived_at IS NULL AND x.publish_at<=now()
 AND (x.unpublish_at IS NULL OR now()<x.unpublish_at) AND b.archived_at IS NULL AND b.classification IN ('PRODUCT','BOTH')
 AND EXISTS(SELECT FROM visible_product_categories v WHERE v.id=x.category_id)
 AND EXISTS(SELECT FROM product_images i JOIN media_assets m ON i.media_id=m.id WHERE i.product_id=x.id AND i.slot='primary' AND m.visibility='public' AND m.status='available' AND m.purpose='product');
 CREATE FUNCTION commercial_price(kind text,resource uuid,brand uuid,category uuid,regular numeric,unit text)
 RETURNS TABLE(effective numeric,saving numeric,promotion jsonb) LANGUAGE sql STABLE AS $$
 SELECT regular-d.amount,d.amount,jsonb_build_object('id',d.id,'name',d.name,'description',d.description,'startsAt',d.starts_at,'endsAt',d.ends_at)
 FROM (SELECT p.*,CASE WHEN p.discount_type='PERCENTAGE' THEN round(regular*p.value/100,2) ELSE p.value END amount
 FROM active_promotions p WHERE regular IS NOT NULL AND (p.currency IS NULL OR p.currency=unit)
 AND ((kind='product' AND (p.product_id=resource OR p.product_brand_id=brand OR p.category_id=category))
 OR (kind='motorcycle' AND (p.motorcycle_id=resource OR p.motorcycle_brand_id=brand)))) d
 WHERE d.amount>0 AND d.amount<regular ORDER BY d.priority DESC,d.amount DESC,d.id LIMIT 1
 $$;
 CREATE VIEW priced_products AS SELECT p.*,coalesce(d.effective,p.price) effective_price,coalesce(d.saving,0.00) saving,d.promotion
 FROM visible_products p LEFT JOIN LATERAL commercial_price('product',p.id,p.brand_id,p.category_id,p.price,p.currency) d ON true;
 CREATE VIEW priced_motorcycles AS SELECT l.*,coalesce(d.effective,l.price) effective_price,coalesce(d.saving,0.00) saving,d.promotion
 FROM visible_motorcycles l JOIN motorcycle_models m ON m.id=l.model_id LEFT JOIN LATERAL commercial_price('motorcycle',l.id,m.brand_id,NULL,l.price,l.currency) d ON true;
 CREATE VIEW commercial_cards AS
 SELECT 'product'::text kind,p.id,p.slug,p.name title,p.sku code,p.brand_id,p.category_id,NULL::text segment,NULL::text condition,
 p.price::text price,p.currency,p.effective_price,p.saving::text saving,p.promotion,p.availability,p.featured,p.created_at,
 (SELECT media_id FROM product_images i WHERE i.product_id=p.id AND slot='primary') cover
 FROM priced_products p
 UNION ALL
 SELECT 'motorcycle',l.id,l.slug,l.title,l.code,m.brand_id,NULL,m.segment,l.condition,l.price::text,l.currency,l.effective_price,l.saving::text,l.promotion,l.availability,l.featured,l.created_at,
 (SELECT media_id FROM motorcycle_images i WHERE i.listing_id=l.id AND slot='primary')
 FROM priced_motorcycles l JOIN motorcycle_models m ON m.id=l.model_id;
 CREATE FUNCTION commercial_norm(v text) RETURNS text LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
 SELECT trim(regexp_replace(lower(translate(v,'ÁÉÍÓÚÜÑáéíóúüñ','AEIOUUNaeiouun')),'[[:space:]]+',' ','g'))
 $$;
 CREATE FUNCTION commercial_grams(v text) RETURNS text[] LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
 SELECT ARRAY(SELECT DISTINCT substr('  '||v||' ',i,3) FROM generate_series(1,char_length(v)+1) i)
 $$;
 CREATE INDEX product_search_vector ON products USING gin(to_tsvector('simple',commercial_norm(name||' '||summary)));
 CREATE INDEX motorcycle_search_vector ON motorcycle_listings USING gin(to_tsvector('simple',commercial_norm(title||' '||(details->>'summary'))));
 CREATE INDEX product_name_grams ON products USING gin(commercial_grams(commercial_norm(name)));
 CREATE INDEX motorcycle_title_grams ON motorcycle_listings USING gin(commercial_grams(commercial_norm(title)));
 CREATE INDEX media_duplicate_checksum ON media_assets(checksum) WHERE purpose='product';
 INSERT INTO permissions VALUES ('promotion.read'),('promotion.manage'),('analytics.read'),('search.manage');
 INSERT INTO role_permissions SELECT 'owner',code FROM permissions WHERE code IN ('promotion.read','promotion.manage','analytics.read','search.manage');
 INSERT INTO role_permissions VALUES ('auditor','promotion.read'),('auditor','analytics.read');
 `,
      { transaction },
    );
  });
}
export async function down({ context }: Migration) {
  const db = context.sequelize;
  await db.transaction(async (transaction) => {
    await db.query(
      `
 LOCK TABLE promotions,search_synonyms,featured_policies,commercial_daily,commercial_quota,commercial_dedup,search_demand,role_permissions IN ACCESS EXCLUSIVE MODE;
 DO $$ BEGIN
 IF EXISTS(SELECT FROM promotions) OR EXISTS(SELECT FROM search_synonyms) OR EXISTS(SELECT FROM featured_policies) OR EXISTS(SELECT FROM commercial_daily)
 OR EXISTS(SELECT FROM commercial_quota) OR EXISTS(SELECT FROM commercial_dedup) OR EXISTS(SELECT FROM search_demand) OR EXISTS(SELECT FROM audit_logs WHERE resource_type IN ('promotion','synonym','featured_policy'))
 THEN RAISE EXCEPTION 'Commerce data or history present'; END IF;
 END $$;
 DELETE FROM role_permissions WHERE (role='owner' AND permission IN ('promotion.read','promotion.manage','analytics.read','search.manage')) OR (role='auditor' AND permission IN ('promotion.read','analytics.read'));
 DELETE FROM permissions WHERE code IN ('promotion.read','promotion.manage','analytics.read','search.manage');
 DROP VIEW commercial_cards;
 DROP VIEW priced_products,priced_motorcycles,visible_workshop;
 DROP VIEW visible_products;
 DROP FUNCTION commercial_price(text,uuid,uuid,uuid,numeric,text);
 DROP VIEW active_promotions;
 DROP INDEX product_search_vector,motorcycle_search_vector,product_name_grams,motorcycle_title_grams,media_duplicate_checksum;
 DROP FUNCTION commercial_grams(text),commercial_norm(text);
 DROP TABLE promotions,search_synonyms,featured_policies,commercial_daily,commercial_quota,commercial_dedup,search_demand;
 `,
      { transaction },
    );
  });
}
