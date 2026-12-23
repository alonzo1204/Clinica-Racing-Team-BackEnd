import type { QueryInterface } from "sequelize";
type Migration = { context: QueryInterface };
export async function up({ context }: Migration) {
  const db = context.sequelize;
  await db.transaction(async (transaction) => {
    await db.query(
      `
 CREATE TABLE workshop_entries(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 kind text NOT NULL CHECK(kind IN ('service','banner','gallery','cms')),
 slug text CHECK(length(slug)<=120 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
 section_key text CHECK(section_key IN ('HOME_INTRO','ABOUT_US','WHY_CHOOSE_US','WORKSHOP_INTRO','CONTACT_INTRO','FAQ')),
 placement text CHECK(placement IN ('HOME_HERO','HOME_SECONDARY','SERVICES','PRODUCTS','MOTORCYCLES','RAFFLES')),
 content jsonb NOT NULL CHECK(jsonb_typeof(content)='object'),
 featured boolean NOT NULL DEFAULT false,
 priority integer NOT NULL DEFAULT 0 CHECK(priority BETWEEN 0 AND 10000),
 display_order integer NOT NULL DEFAULT 0 CHECK(display_order BETWEEN 0 AND 10000),
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','PUBLISHED','ARCHIVED')),
 publish_at timestamptz, unpublish_at timestamptz, archived_at timestamptz,
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 created_by uuid NOT NULL REFERENCES admins,updated_by uuid NOT NULL REFERENCES admins,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((kind IN ('service','gallery'))=(slug IS NOT NULL)),
 CHECK((kind='cms')=(section_key IS NOT NULL)),
 CHECK((kind='banner')=(placement IS NOT NULL)),
 CHECK(kind='banner' OR priority=0),
 CHECK(kind IN ('service','gallery') OR NOT featured),
 CHECK((status='ARCHIVED')=(archived_at IS NOT NULL)),
 CHECK(status<>'PUBLISHED' OR publish_at IS NOT NULL),
 CHECK(unpublish_at IS NULL OR publish_at IS NULL OR publish_at<unpublish_at),
 UNIQUE(kind,slug));
 CREATE UNIQUE INDEX workshop_section ON workshop_entries(section_key) WHERE archived_at IS NULL;
 CREATE INDEX workshop_order ON workshop_entries(kind,priority DESC,display_order,id);
 CREATE INDEX workshop_public ON workshop_entries(kind,placement,featured,publish_at,unpublish_at) WHERE status='PUBLISHED' AND archived_at IS NULL;
 CREATE TABLE workshop_images(
 entry_id uuid NOT NULL REFERENCES workshop_entries,
 media_id uuid NOT NULL REFERENCES media_assets,
 slot text NOT NULL CHECK(slot IN ('primary','desktop','mobile','cover','additional','section','og')),
 alt text NOT NULL CHECK(length(alt) BETWEEN 1 AND 240),
 stage text CHECK(stage IN ('BEFORE','AFTER','PROCESS','RESULT')),
 position integer NOT NULL CHECK(position BETWEEN 0 AND 23),
 PRIMARY KEY(entry_id,position),UNIQUE(entry_id,slot,media_id));
 CREATE UNIQUE INDEX workshop_single_image ON workshop_images(entry_id,slot) WHERE slot<>'additional';
 CREATE INDEX workshop_media_owner ON workshop_images(media_id);
 CREATE VIEW media_references AS
 SELECT logo_id AS media_id FROM business_settings WHERE logo_id IS NOT NULL
 UNION ALL SELECT favicon_id FROM business_settings WHERE favicon_id IS NOT NULL
 UNION ALL SELECT media_id FROM workshop_images;
 INSERT INTO permissions(code)
 SELECT k||'.'||cap FROM unnest(ARRAY['service','banner','gallery','cms']) k CROSS JOIN unnest(ARRAY['read','manage']) cap;
 INSERT INTO role_permissions(role,permission)
 SELECT r.code,p.code FROM roles r CROSS JOIN permissions p
 WHERE split_part(p.code,'.',1) IN ('service','banner','gallery','cms')
 AND (r.code='owner' OR (r.code IN ('auditor','operator') AND split_part(p.code,'.',2)='read'));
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
 LOCK TABLE workshop_entries,workshop_images,role_permissions IN ACCESS EXCLUSIVE MODE;
 DO $$ BEGIN
 IF EXISTS(SELECT FROM workshop_entries) OR EXISTS(SELECT FROM audit_logs WHERE resource_type IN ('service','banner','gallery','cms'))
 THEN RAISE EXCEPTION 'CMS content or history present'; END IF;
 END $$;
 DELETE FROM role_permissions WHERE role IN ('owner','operator','auditor') AND permission IN
 ('service.read','banner.read','gallery.read','cms.read','service.manage','banner.manage','gallery.manage','cms.manage')
 AND (role='owner' OR split_part(permission,'.',2)='read');
 DELETE FROM permissions WHERE code IN ('service.read','banner.read','gallery.read','cms.read','service.manage','banner.manage','gallery.manage','cms.manage');
 DROP VIEW media_references;
 DROP TABLE workshop_images,workshop_entries;
 `,
      { transaction },
    );
  });
}
