import type { QueryInterface } from "sequelize";
type Input = { context: QueryInterface };
export async function up({ context }: Input) {
  const db = context.sequelize;
  await db.transaction(async (transaction) => {
    await db.query(
      `
 CREATE TABLE media_assets(
 id uuid PRIMARY KEY,storage_key uuid NOT NULL UNIQUE,
 original_name text NOT NULL,mime text NOT NULL CHECK(mime IN ('image/jpeg','image/png','image/webp')),
 bytes integer NOT NULL CHECK(bytes>0),checksum char(64) NOT NULL,
 width integer NOT NULL CHECK(width>0),height integer NOT NULL CHECK(height>0),
 visibility text NOT NULL CHECK(visibility IN ('public','private')),
 purpose text NOT NULL CHECK(purpose IN ('branding','banner','service','gallery','product','motorcycle','prize','receipt')),
 CHECK((purpose='receipt')=(visibility='private')),
 status text NOT NULL CHECK(status IN ('pending','available','failed','archived')),
 variants jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(variants)='object'),
 created_by uuid NOT NULL REFERENCES admins,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 available_at timestamptz,archived_at timestamptz,cleaned_at timestamptz,
 CHECK((status='archived')=(archived_at IS NOT NULL)),
 CHECK(cleaned_at IS NULL OR (status='failed' AND (visibility='public' OR available_at IS NULL))));
 CREATE INDEX media_recent ON media_assets(created_at DESC,id DESC);
 CREATE INDEX media_owner ON media_assets(created_by,visibility);
 CREATE INDEX media_cleanup ON media_assets(updated_at) WHERE cleaned_at IS NULL AND status IN ('pending','failed');
 CREATE TABLE business_settings(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),singleton boolean NOT NULL UNIQUE DEFAULT true CHECK(singleton),
 version integer NOT NULL DEFAULT 0 CHECK(version>=0),
 name text,legal_name text,ruc text CHECK(ruc ~ '^[0-9]{11}$'),description text,
 logo_id uuid REFERENCES media_assets,favicon_id uuid REFERENCES media_assets,
 phones jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(phones)='array'),
 whatsapp text,whatsapp_message text,email text,address text,location jsonb,
 hours jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(hours)='object'),
 social jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(social)='object'),
 seo jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(seo)='object'),
 contact text,footer text,updated_by uuid REFERENCES admins,updated_at timestamptz NOT NULL DEFAULT clock_timestamp());
 INSERT INTO business_settings DEFAULT VALUES;
 CREATE TABLE audit_logs(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),actor_id uuid REFERENCES admins,process text,
 CHECK(num_nonnulls(actor_id,process)=1),
 action text NOT NULL,resource_type text NOT NULL,resource_id uuid NOT NULL,
 before_state jsonb,after_state jsonb,reason text,request_id uuid NOT NULL,
 metadata jsonb NOT NULL DEFAULT '{}',created_at timestamptz NOT NULL DEFAULT clock_timestamp());
 CREATE INDEX audit_recent ON audit_logs(created_at DESC,id DESC);
 CREATE INDEX audit_actor ON audit_logs(actor_id,created_at DESC);
 CREATE INDEX audit_resource ON audit_logs(resource_type,resource_id,created_at DESC);
 CREATE INDEX audit_action ON audit_logs(action,created_at DESC);
 INSERT INTO permissions VALUES ('business.settings.read'),('audit.read'),('media.read'),('media.manage'),('media.private.read');
 INSERT INTO role_permissions VALUES
 ('owner','business.settings.read'),('owner','audit.read'),('owner','media.read'),('owner','media.manage'),('owner','media.private.read'),
 ('auditor','audit.read'),('auditor','business.settings.read'),('operator','media.read'),('operator','media.manage');
 `,
      { transaction },
    );
  });
}
export async function down({ context }: Input) {
  const db = context.sequelize;
  await db.transaction(async (transaction) => {
    await db.query(
      `
 LOCK TABLE business_settings,media_assets,audit_logs,role_permissions IN ACCESS EXCLUSIVE MODE;
 DO $$ BEGIN
 IF EXISTS(SELECT FROM media_assets) OR EXISTS(SELECT FROM audit_logs) OR EXISTS(SELECT FROM business_settings WHERE version<>0 OR updated_by IS NOT NULL OR num_nonnulls(name,legal_name,ruc,description,logo_id,favicon_id,whatsapp,whatsapp_message,email,address,location,contact,footer)>0 OR phones<>'[]'::jsonb OR hours<>'{}'::jsonb OR seo<>'{}'::jsonb OR social<>'{}'::jsonb)
 THEN RAISE EXCEPTION 'Business data present'; END IF;
 END $$;
 DELETE FROM role_permissions WHERE (role,permission) IN
 (('owner','business.settings.read'),('owner','audit.read'),('owner','media.read'),('owner','media.manage'),('owner','media.private.read'),
 ('auditor','audit.read'),('auditor','business.settings.read'),('operator','media.read'),('operator','media.manage'));
 DELETE FROM permissions WHERE code IN ('business.settings.read','audit.read','media.read','media.manage','media.private.read');
 DROP TABLE business_settings,audit_logs,media_assets;
 `,
      { transaction },
    );
  });
}
