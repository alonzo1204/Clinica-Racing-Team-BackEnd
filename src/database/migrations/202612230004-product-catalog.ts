import type { QueryInterface } from "sequelize";
type Migration = { context: QueryInterface };
const base = `id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),archived_at timestamptz`;
const prior = `CREATE OR REPLACE VIEW media_references AS
 SELECT logo_id AS media_id FROM business_settings WHERE logo_id IS NOT NULL
 UNION ALL SELECT favicon_id FROM business_settings WHERE favicon_id IS NOT NULL
 UNION ALL SELECT media_id FROM workshop_images`;
export async function up({ context }: Migration) {
  const db = context.sequelize;
  await db.transaction(async (transaction) => {
    await db.query(
      `
 CREATE TABLE brands(
 ${base},name text NOT NULL,name_key text UNIQUE NOT NULL,slug text UNIQUE NOT NULL,
 classification text NOT NULL CHECK(classification IN ('PRODUCT','MOTORCYCLE','BOTH')),
 description text,website text,logo_id uuid REFERENCES media_assets);
 CREATE INDEX brand_logo ON brands(logo_id) WHERE logo_id IS NOT NULL;
 CREATE TABLE product_categories(
 ${base},name text NOT NULL,slug text UNIQUE NOT NULL,parent_id uuid REFERENCES product_categories,
 CHECK(parent_id<>id),description text,image_id uuid REFERENCES media_assets,seo_image_id uuid REFERENCES media_assets,
 seo jsonb NOT NULL DEFAULT '{}',display_order integer NOT NULL CHECK(display_order>=0),active boolean NOT NULL);
 CREATE INDEX category_parent ON product_categories(parent_id,display_order,id);
 CREATE INDEX category_image ON product_categories(image_id) WHERE image_id IS NOT NULL;
 CREATE INDEX category_seo ON product_categories(seo_image_id) WHERE seo_image_id IS NOT NULL;
 CREATE TABLE product_attribute_definitions(
 ${base}, category_id uuid NOT NULL REFERENCES product_categories, key text NOT NULL,name text NOT NULL,
 data_type text NOT NULL CHECK(data_type IN ('TEXT','NUMBER','BOOLEAN','SELECT','MULTI_SELECT')),
 unit text,options jsonb NOT NULL CHECK(jsonb_typeof(options)='array'),
 required boolean NOT NULL,filterable boolean NOT NULL,display_order integer NOT NULL CHECK(display_order>=0),
 UNIQUE(category_id,key));
 CREATE TABLE products(
 ${base},name text NOT NULL,slug text NOT NULL UNIQUE,sku text NOT NULL UNIQUE CHECK(sku=upper(sku)),
 brand_id uuid NOT NULL REFERENCES brands,category_id uuid NOT NULL REFERENCES product_categories,
 summary text NOT NULL,description text NOT NULL,
 currency char(3) NOT NULL CHECK(currency ~ '^[A-Z]{3}$'), price numeric(14,2),
 price_mode text NOT NULL CHECK((price_mode='CONSULT' AND price IS NULL) OR (price_mode='FIXED' AND price IS NOT NULL AND price>0)),
 availability text NOT NULL CHECK(availability IN ('AVAILABLE','OUT_OF_STOCK')),
 fitment text NOT NULL CHECK(fitment IN ('UNIVERSAL','SPECIFIC','UNSPECIFIED')),
 attributes jsonb NOT NULL CHECK(jsonb_typeof(attributes)='object'),seo jsonb NOT NULL,
 featured boolean NOT NULL,status text NOT NULL CHECK(status IN ('DRAFT','PUBLISHED','ARCHIVED')),
 publish_at timestamptz,unpublish_at timestamptz,
 CHECK((status='ARCHIVED')=(archived_at IS NOT NULL)), CHECK(status<>'PUBLISHED' OR publish_at IS NOT NULL),
 CHECK(publish_at IS NULL OR unpublish_at IS NULL OR publish_at<unpublish_at));
 CREATE INDEX products_brand ON products(brand_id);
 CREATE INDEX products_category ON products(category_id);
 CREATE INDEX products_recent ON products(created_at DESC,id) WHERE status='PUBLISHED';
 CREATE INDEX products_price ON products(currency,price,id) WHERE status='PUBLISHED';
 CREATE INDEX products_attributes ON products USING gin(attributes);
 CREATE TABLE product_images(
 product_id uuid NOT NULL REFERENCES products, media_id uuid NOT NULL REFERENCES media_assets,
 position integer NOT NULL CHECK(position BETWEEN 0 AND 23),alt text NOT NULL,
 slot text NOT NULL CHECK(slot IN ('primary','additional','og')),
 PRIMARY KEY(product_id,position), UNIQUE(product_id,slot,media_id));
 CREATE UNIQUE INDEX product_single_image ON product_images(product_id,slot) WHERE slot<>'additional';
 CREATE INDEX product_media ON product_images(media_id);
 CREATE TABLE product_identifiers(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),product_id uuid NOT NULL REFERENCES products,
 type text NOT NULL CHECK(type IN ('MPN','OEM_PART_NUMBER','EAN','UPC','OTHER')),
 code text NOT NULL,normalized text NOT NULL,manufacturer_id uuid REFERENCES brands,context text NOT NULL,
 CHECK((type IN ('MPN','OEM_PART_NUMBER'))=(manufacturer_id IS NOT NULL)));
 CREATE INDEX identifier_product ON product_identifiers(product_id);
 CREATE UNIQUE INDEX unique_trade_code ON product_identifiers(normalized) WHERE type IN ('EAN','UPC');
 CREATE UNIQUE INDEX unique_maker_code ON product_identifiers(manufacturer_id,type,normalized,context) WHERE manufacturer_id IS NOT NULL;
 CREATE UNIQUE INDEX product_other_code ON product_identifiers(product_id,normalized,context) WHERE type='OTHER';
 CREATE INDEX identifier_lookup ON product_identifiers(normalized);
 CREATE TABLE product_compatibilities(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),product_id uuid NOT NULL REFERENCES products,
 manufacturer_id uuid NOT NULL REFERENCES brands,model text NOT NULL,generation text NOT NULL,variant text NOT NULL,
 year_from integer NOT NULL CHECK(year_from BETWEEN 1885 AND 2100),year_to integer NOT NULL CHECK(year_to BETWEEN year_from AND 2100),notes text,
 UNIQUE(product_id,manufacturer_id,model,generation,variant,year_from,year_to));
 CREATE INDEX fitment_maker ON product_compatibilities(manufacturer_id,model);
 CREATE VIEW visible_product_categories AS WITH RECURSIVE tree AS (
 SELECT c.* FROM product_categories c WHERE c.parent_id IS NULL AND c.active AND c.archived_at IS NULL
 UNION ALL SELECT c.* FROM product_categories c JOIN tree t ON c.parent_id=t.id WHERE c.active AND c.archived_at IS NULL)
 SELECT * FROM tree;
 ${prior}
 UNION ALL SELECT logo_id FROM brands WHERE logo_id IS NOT NULL
 UNION ALL SELECT image_id FROM product_categories WHERE image_id IS NOT NULL
 UNION ALL SELECT seo_image_id FROM product_categories WHERE seo_image_id IS NOT NULL
 UNION ALL SELECT media_id FROM product_images;
 INSERT INTO permissions VALUES('catalog.read');
 INSERT INTO role_permissions VALUES('auditor','catalog.read'),('owner','catalog.read');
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
 LOCK TABLE brands,product_categories,products,product_attribute_definitions,role_permissions IN ACCESS EXCLUSIVE MODE;
 DO $$ BEGIN
 IF EXISTS(SELECT FROM brands) OR EXISTS(SELECT FROM product_categories) OR EXISTS(SELECT FROM audit_logs WHERE resource_type IN ('brand','category','product','product_identifier','product_attribute','product_compatibility'))
 THEN RAISE EXCEPTION 'Catalog data or history present'; END IF;
 END $$;
 DELETE FROM role_permissions WHERE role IN ('owner','auditor') AND permission='catalog.read';
 DELETE FROM permissions WHERE code='catalog.read';
 ${prior};
 DROP VIEW visible_product_categories;
 DROP TABLE product_compatibilities,product_identifiers,product_images,products,product_attribute_definitions,product_categories,brands;
 `,
      { transaction },
    );
  });
}
