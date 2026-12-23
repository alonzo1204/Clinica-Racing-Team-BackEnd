import type { QueryInterface } from "sequelize";
type Migration = { context: QueryInterface };
const base = `id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),archived_at timestamptz`;
export async function up({ context }: Migration) {
  const db = context.sequelize;
  await db.transaction(async (transaction) => {
    await db.query(
      `
 CREATE TABLE motorcycle_models(
 ${base},brand_id uuid NOT NULL REFERENCES brands,slug text NOT NULL UNIQUE,
 name text NOT NULL,generation text,variant text,identity_key text NOT NULL,
 year_from integer NOT NULL CHECK(year_from BETWEEN 1885 AND 2100),year_to integer NOT NULL CHECK(year_to BETWEEN year_from AND 2100),
 segment text NOT NULL,active boolean NOT NULL,specifications jsonb NOT NULL CHECK(jsonb_typeof(specifications)='object'),
 UNIQUE(brand_id,identity_key,year_from,year_to));
 CREATE FUNCTION protect_motorcycle_brand() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
 IF (NEW.archived_at IS NOT NULL OR NEW.classification='PRODUCT') AND EXISTS(SELECT FROM motorcycle_models WHERE brand_id=NEW.id)
 THEN RAISE unique_violation USING MESSAGE='Referenced motorcycle manufacturer'; END IF;
 RETURN NEW;
 END $$;
 CREATE TRIGGER protect_motorcycle_brand BEFORE UPDATE OF archived_at,classification ON brands FOR EACH ROW EXECUTE FUNCTION protect_motorcycle_brand();
 CREATE TABLE motorcycle_listings(
 ${base},model_id uuid NOT NULL REFERENCES motorcycle_models,model_version integer NOT NULL CHECK(model_version>0),
 specifications jsonb NOT NULL CHECK(jsonb_typeof(specifications)='object'),
 code text NOT NULL UNIQUE CHECK(code=upper(code)),slug text NOT NULL UNIQUE,
 title text NOT NULL,model_year integer NOT NULL CHECK(model_year BETWEEN 1885 AND 2100),
 manufacture_year integer CHECK(manufacture_year BETWEEN 1885 AND 2100),
 condition text NOT NULL CHECK(condition IN ('NEW','USED')),mileage integer CHECK(mileage>=0),
 details jsonb NOT NULL CHECK(jsonb_typeof(details)='object'),
 currency char(3) NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),price numeric(14,2),
 price_mode text NOT NULL CHECK((price_mode='CONSULT' AND price IS NULL) OR (price_mode='FIXED' AND price IS NOT NULL AND price>0)),
 availability text NOT NULL CHECK(availability IN ('AVAILABLE','SOLD','UNAVAILABLE')),
 featured boolean NOT NULL,status text NOT NULL CHECK(status IN ('DRAFT','PUBLISHED','ARCHIVED')),
 publish_at timestamptz,unpublish_at timestamptz,
 CHECK((status='ARCHIVED')=(archived_at IS NOT NULL)),CHECK(status<>'PUBLISHED' OR publish_at IS NOT NULL),
 CHECK(publish_at IS NULL OR unpublish_at IS NULL OR publish_at<unpublish_at));
 CREATE INDEX motorcycle_model_ref ON motorcycle_listings(model_id,model_year);
 CREATE INDEX motorcycle_recent ON motorcycle_listings(created_at DESC,id) WHERE status='PUBLISHED';
 CREATE INDEX motorcycle_price ON motorcycle_listings(currency,price,id) WHERE status='PUBLISHED';
 CREATE TABLE motorcycle_images(
 listing_id uuid NOT NULL REFERENCES motorcycle_listings,media_id uuid NOT NULL REFERENCES media_assets,
 position integer NOT NULL CHECK(position BETWEEN 0 AND 23),alt text NOT NULL,
 slot text NOT NULL CHECK(slot IN ('primary','additional','og')),
 PRIMARY KEY(listing_id,position), UNIQUE(listing_id,slot,media_id));
 CREATE UNIQUE INDEX motorcycle_single_image ON motorcycle_images(listing_id,slot) WHERE slot<>'additional';
 CREATE INDEX motorcycle_media ON motorcycle_images(media_id);
 ALTER VIEW media_references RENAME TO media_references_before_motorcycles;
 CREATE VIEW media_references AS SELECT media_id FROM media_references_before_motorcycles UNION ALL SELECT media_id FROM motorcycle_images;
 CREATE VIEW visible_motorcycles AS SELECT l.* FROM motorcycle_listings l JOIN motorcycle_models m ON m.id=l.model_id JOIN brands b ON b.id=m.brand_id
 WHERE l.status='PUBLISHED' AND l.publish_at<=now() AND (l.unpublish_at IS NULL OR l.unpublish_at>now())
 AND m.active AND m.archived_at IS NULL AND b.archived_at IS NULL AND b.classification IN ('MOTORCYCLE','BOTH')
 AND EXISTS(SELECT FROM motorcycle_images i JOIN media_assets a ON a.id=i.media_id WHERE i.listing_id=l.id AND i.slot='primary' AND a.visibility='public' AND a.purpose='motorcycle' AND a.status='available');
 INSERT INTO permissions VALUES('motorcycle.read');
 INSERT INTO role_permissions VALUES('owner','motorcycle.read'),('auditor','motorcycle.read');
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
 LOCK TABLE motorcycle_models,motorcycle_listings,role_permissions IN ACCESS EXCLUSIVE MODE;
 DO $$ BEGIN
 IF EXISTS(SELECT FROM motorcycle_models) OR EXISTS(SELECT FROM audit_logs WHERE resource_type IN ('motorcycle_model','motorcycle_listing'))
 THEN RAISE EXCEPTION 'Motorcycle data or history present'; END IF;
 END $$;
 DELETE FROM role_permissions WHERE role IN ('owner','auditor') AND permission='motorcycle.read';
 DELETE FROM permissions WHERE code='motorcycle.read';
 DROP VIEW media_references,visible_motorcycles;
 ALTER VIEW media_references_before_motorcycles RENAME TO media_references;
 DROP TRIGGER protect_motorcycle_brand ON brands;
 DROP FUNCTION protect_motorcycle_brand();
 DROP TABLE motorcycle_images,motorcycle_listings,motorcycle_models;
 `,
      { transaction },
    );
  });
}
