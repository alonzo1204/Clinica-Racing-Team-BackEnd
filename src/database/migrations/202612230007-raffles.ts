import type { QueryInterface } from "sequelize";
type Migration = { context: QueryInterface };
const base = `id uuid PRIMARY KEY DEFAULT gen_random_uuid(), version integer NOT NULL DEFAULT 1 CHECK(version>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),archived_at timestamptz`;
const purposes =
  "'branding','banner','service','gallery','product','motorcycle','prize','receipt'";
function images(owner: "event" | "prize") {
  const slots =
    owner === "event"
      ? "'primary','additional','og'"
      : "'primary','additional'";
  return `CREATE TABLE raffle_${owner}_images(
 owner_id uuid NOT NULL REFERENCES raffle_${owner}s,media_id uuid NOT NULL REFERENCES media_assets,
 position int NOT NULL CHECK(position BETWEEN 0 AND 23),slot text NOT NULL CHECK(slot IN (${slots})),alt text NOT NULL,
 PRIMARY KEY(owner_id,position),UNIQUE(owner_id,slot,media_id));
 CREATE UNIQUE INDEX raffle_${owner}_single ON raffle_${owner}_images(owner_id,slot) WHERE slot<>'additional';
 CREATE INDEX raffle_${owner}_media ON raffle_${owner}_images(media_id);`;
}
export async function up({ context }: Migration) {
  const db = context.sequelize;
  await db.transaction(async (transaction) => {
    await db.query(
      `
 ALTER TABLE media_assets DROP CONSTRAINT media_assets_purpose_check,
 ADD CONSTRAINT media_assets_purpose_check CHECK(purpose IN (${purposes},'raffle'));
 CREATE TABLE raffle_events(
 ${base},code text UNIQUE NOT NULL CHECK(code=upper(code)),slug text UNIQUE NOT NULL,
 name text NOT NULL,summary text NOT NULL,description text NOT NULL,featured boolean NOT NULL,seo jsonb NOT NULL,stream_url text,
 unit_price numeric(14,2) NOT NULL CHECK(unit_price>0),currency char(3) NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),capacity int NOT NULL CHECK(capacity>0),
 publish_at timestamptz NOT NULL,opens_at timestamptz NOT NULL,closes_at timestamptz NOT NULL,draw_at timestamptz NOT NULL,time_zone text NOT NULL,
 CHECK(publish_at<=opens_at AND opens_at<closes_at AND closes_at<=draw_at),
 ticket_mode text NOT NULL CHECK(ticket_mode IN ('LEGACY','INCREMENTAL_POOL')),
 number_from int NOT NULL CHECK(number_from>=0),number_to int NOT NULL CHECK(number_to::bigint-number_from+1>=capacity),
 block_size int,refill_threshold int,
 CHECK((ticket_mode='LEGACY' AND block_size IS NULL AND refill_threshold IS NULL) OR
 (ticket_mode='INCREMENTAL_POOL' AND block_size IS NOT NULL AND refill_threshold IS NOT NULL AND block_size BETWEEN 1 AND capacity AND refill_threshold BETWEEN 0 AND block_size-1)),
 winner_mode text NOT NULL CHECK(winner_mode IN ('INTERNAL_DRAW','EXTERNAL_RESULT')),
 state text NOT NULL DEFAULT 'DRAFT' CHECK(state IN ('DRAFT','SCHEDULED','OPEN','PAUSED','SALES_CLOSED','RECONCILING','READY_TO_DRAW','COMPLETED','CANCELLED')),
 published boolean NOT NULL DEFAULT false,current_terms_id uuid,last_action text,
 CHECK(state IN ('DRAFT','CANCELLED') OR current_terms_id IS NOT NULL),
 CHECK(archived_at IS NULL OR NOT published));
 CREATE INDEX raffle_visibility ON raffle_events(publish_at DESC,id) WHERE published AND archived_at IS NULL;
 CREATE INDEX raffle_starts ON raffle_events(opens_at) WHERE state='SCHEDULED' AND archived_at IS NULL;
 CREATE INDEX raffle_closes ON raffle_events(closes_at) WHERE state IN ('OPEN','PAUSED') AND archived_at IS NULL;
 CREATE TABLE raffle_prizes(${base},event_id uuid NOT NULL REFERENCES raffle_events,name text NOT NULL,description text NOT NULL,
 position int NOT NULL CHECK(position>0),reference_value numeric(14,2),currency char(3),delivery_conditions text NOT NULL,
 CHECK((reference_value IS NULL AND currency IS NULL) OR (reference_value IS NOT NULL AND reference_value>0 AND currency IS NOT NULL AND currency ~ '^[A-Z]{3}$')));
 CREATE UNIQUE INDEX raffle_positions ON raffle_prizes(event_id,position) WHERE archived_at IS NULL;
 CREATE TABLE raffle_terms_versions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),event_id uuid NOT NULL REFERENCES raffle_events,
 version int NOT NULL CHECK(version>0),title text NOT NULL,content jsonb NOT NULL CHECK(jsonb_typeof(content)='array' AND jsonb_array_length(content)>0),
 content_hash char(64) NOT NULL CHECK(content_hash ~ '^[a-f0-9]{64}$'),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),created_by uuid NOT NULL REFERENCES admins,
 published_at timestamptz,published_by uuid REFERENCES admins,CHECK((published_at IS NULL)=(published_by IS NULL)),
 UNIQUE(event_id,version),UNIQUE(event_id,id));
 ALTER TABLE raffle_events ADD FOREIGN KEY(id,current_terms_id) REFERENCES raffle_terms_versions(event_id,id);
 CREATE FUNCTION guard_raffle_terms() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
 IF TG_OP='DELETE' OR OLD.published_at IS NOT NULL OR NEW.published_at IS NULL OR
 (to_jsonb(NEW)-'published_at'-'published_by') IS DISTINCT FROM (to_jsonb(OLD)-'published_at'-'published_by')
 THEN RAISE EXCEPTION 'Immutable raffle terms'; END IF;
 RETURN NEW;
 END $$;
 CREATE TRIGGER immutable_raffle_terms BEFORE UPDATE OR DELETE ON raffle_terms_versions FOR EACH ROW EXECUTE FUNCTION guard_raffle_terms();
 ${images("event")}
 ${images("prize")}
 CREATE FUNCTION guard_raffle_config() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
 IF NEW.code IS DISTINCT FROM OLD.code OR NEW.slug IS DISTINCT FROM OLD.slug OR
 ((OLD.state<>'DRAFT' OR OLD.published) AND
 ROW(NEW.unit_price,NEW.currency,NEW.capacity,NEW.publish_at,NEW.opens_at,NEW.closes_at,NEW.draw_at,NEW.time_zone,
 NEW.ticket_mode,NEW.number_from,NEW.number_to,NEW.block_size,NEW.refill_threshold,NEW.winner_mode,NEW.current_terms_id)
 IS DISTINCT FROM
 ROW(OLD.unit_price,OLD.currency,OLD.capacity,OLD.publish_at,OLD.opens_at,OLD.closes_at,OLD.draw_at,OLD.time_zone,
 OLD.ticket_mode,OLD.number_from,OLD.number_to,OLD.block_size,OLD.refill_threshold,OLD.winner_mode,OLD.current_terms_id))
 THEN RAISE EXCEPTION 'Frozen raffle configuration'; END IF;
 IF NEW.current_terms_id IS NOT NULL AND NOT EXISTS(SELECT FROM raffle_terms_versions WHERE id=NEW.current_terms_id AND event_id=NEW.id AND published_at IS NOT NULL)
 THEN RAISE EXCEPTION 'Unpublished terms'; END IF;
 RETURN NEW;
 END $$;
 CREATE TRIGGER frozen_raffle_config BEFORE UPDATE ON raffle_events FOR EACH ROW EXECUTE FUNCTION guard_raffle_config();
 CREATE FUNCTION guard_raffle_prizes() RETURNS trigger LANGUAGE plpgsql AS $$
 DECLARE parent_id uuid;
 BEGIN
 IF TG_TABLE_NAME='raffle_prizes' THEN
 IF TG_OP='DELETE' OR (TG_OP='UPDATE' AND OLD.event_id<>NEW.event_id) THEN RAISE EXCEPTION 'Archive prizes in their event'; END IF;
 parent_id:=NEW.event_id;
 ELSE
 IF TG_OP='UPDATE' AND OLD.owner_id<>NEW.owner_id THEN RAISE EXCEPTION 'Cannot move prize image'; END IF;
 SELECT event_id INTO parent_id FROM raffle_prizes WHERE id=CASE WHEN TG_OP='DELETE' THEN OLD.owner_id ELSE NEW.owner_id END;
 END IF;
 PERFORM id FROM raffle_events WHERE id=parent_id AND state='DRAFT' AND NOT published AND archived_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Frozen raffle prizes'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
 END $$;
 CREATE TRIGGER frozen_prizes BEFORE INSERT OR UPDATE OR DELETE ON raffle_prizes FOR EACH ROW EXECUTE FUNCTION guard_raffle_prizes();
 CREATE TRIGGER frozen_prize_images BEFORE INSERT OR UPDATE OR DELETE ON raffle_prize_images FOR EACH ROW EXECUTE FUNCTION guard_raffle_prizes();
 ALTER VIEW media_references RENAME TO media_references_before_raffles;
 CREATE VIEW media_references AS SELECT media_id FROM media_references_before_raffles
 UNION ALL SELECT media_id FROM raffle_event_images UNION ALL SELECT media_id FROM raffle_prize_images;
 CREATE FUNCTION raffle_status(at_time timestamptz) RETURNS TABLE(event_id uuid,visible boolean,effective_state text,eligible boolean,ready boolean)
 LANGUAGE sql STABLE AS $$
 WITH validated AS (
 SELECT e.*, (t.published_at IS NOT NULL AND EXISTS(SELECT FROM raffle_prizes p WHERE p.event_id=e.id AND p.archived_at IS NULL)
 AND EXISTS(SELECT FROM raffle_event_images i JOIN media_assets m ON i.media_id=m.id WHERE i.owner_id=e.id AND i.slot='primary' AND m.purpose='raffle' AND m.status='available' AND m.visibility='public')) AS valid
 FROM raffle_events e LEFT JOIN raffle_terms_versions t ON t.id=e.current_terms_id AND t.event_id=e.id),
 timed AS (
 SELECT id,valid,(valid AND published AND archived_at IS NULL AND publish_at<=at_time AND state NOT IN ('DRAFT','CANCELLED')) shown,
 CASE WHEN state IN ('SCHEDULED','OPEN','PAUSED') AND at_time>=closes_at THEN 'SALES_CLOSED' ELSE state END effective,opens_at FROM validated)
 SELECT id,shown,effective,shown AND effective='OPEN' AND opens_at<=at_time,valid FROM timed
 $$;
 INSERT INTO permissions VALUES('event.read');
 INSERT INTO role_permissions VALUES('owner','event.read'),('auditor','event.read');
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
 LOCK TABLE raffle_events,raffle_prizes,raffle_terms_versions,media_assets,role_permissions IN ACCESS EXCLUSIVE MODE;
 DO $$ BEGIN
 IF EXISTS(SELECT FROM raffle_events) OR EXISTS(SELECT FROM media_assets WHERE purpose='raffle') OR EXISTS(SELECT FROM audit_logs WHERE resource_type IN ('raffle_event','raffle_prize','raffle_terms_version','raffle_lifecycle'))
 THEN RAISE EXCEPTION 'Raffle data or history present'; END IF;
 END $$;
 DELETE FROM role_permissions WHERE role IN ('owner','auditor') AND permission='event.read';
 DELETE FROM permissions WHERE code='event.read';
 DROP VIEW media_references;
 ALTER VIEW media_references_before_raffles RENAME TO media_references;
 DROP FUNCTION raffle_status(timestamptz);
 DROP TABLE raffle_event_images,raffle_prize_images,raffle_prizes,raffle_terms_versions,raffle_events;
 DROP FUNCTION guard_raffle_terms(),guard_raffle_config(),guard_raffle_prizes();
 ALTER TABLE media_assets DROP CONSTRAINT media_assets_purpose_check,
 ADD CONSTRAINT media_assets_purpose_check CHECK(purpose IN (${purposes}));
 `,
      { transaction },
    );
  });
}
