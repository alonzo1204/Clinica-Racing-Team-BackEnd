import type { QueryInterface } from "sequelize";
type Migration = { context: QueryInterface };
export async function up({ context }: Migration) {
  await context.sequelize.transaction(async (transaction) => {
    await context.sequelize.query(
      `
ALTER TABLE raffle_tickets ADD CONSTRAINT snapshot_ticket UNIQUE(event_id,id);
ALTER TABLE raffle_prizes ADD CONSTRAINT award_prize UNIQUE(event_id,id);
CREATE TABLE raffle_snapshots(event_id uuid PRIMARY KEY REFERENCES raffle_events,version int NOT NULL,quantity int NOT NULL CHECK(quantity>0),hash char(64) NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),actor_id uuid NOT NULL REFERENCES admins);
CREATE TABLE raffle_eligible(event_id uuid NOT NULL REFERENCES raffle_snapshots,ticket_id uuid NOT NULL,ordinal int NOT NULL CHECK(ordinal>=0),PRIMARY KEY(event_id,ordinal),UNIQUE(event_id,ticket_id),FOREIGN KEY(event_id,ticket_id) REFERENCES raffle_tickets(event_id,id));
CREATE TABLE raffle_results(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),event_id uuid NOT NULL REFERENCES raffle_snapshots,prize_id uuid NOT NULL,actor_id uuid NOT NULL REFERENCES admins,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
algorithm text NOT NULL,ticket_id uuid,source text,reference text,evidence text,occurred_at timestamptz,
UNIQUE(event_id,prize_id),FOREIGN KEY(event_id,prize_id) REFERENCES raffle_prizes(event_id,id),FOREIGN KEY(event_id,ticket_id) REFERENCES raffle_eligible(event_id,ticket_id),
CHECK((algorithm='NODE_RANDOM_INT_V1' AND ticket_id IS NOT NULL AND num_nonnulls(source,reference,evidence,occurred_at)=0) OR (algorithm='EXTERNAL_PENDING' AND ticket_id IS NULL AND num_nonnulls(source,reference,evidence,occurred_at)=4)));
CREATE TABLE raffle_closing_log(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),event_id uuid NOT NULL REFERENCES raffle_events,actor_id uuid NOT NULL REFERENCES admins,command text NOT NULL,reason text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE FUNCTION guard_draw() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
 IF TG_TABLE_NAME='raffle_eligible' AND EXISTS(SELECT FROM raffle_events e JOIN raffle_snapshots s ON e.id=s.event_id WHERE e.id=NEW.event_id AND e.state='RECONCILING' AND NEW.ordinal<s.quantity) THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'Snapshot sealed';
 END IF;
 RAISE EXCEPTION 'Immutable draw history';
END $$;
CREATE TRIGGER sealed_snapshot BEFORE UPDATE OR DELETE ON raffle_snapshots FOR EACH ROW EXECUTE FUNCTION guard_draw();
CREATE TRIGGER sealed_entries BEFORE INSERT OR UPDATE OR DELETE ON raffle_eligible FOR EACH ROW EXECUTE FUNCTION guard_draw();
CREATE TRIGGER sealed_result BEFORE UPDATE OR DELETE ON raffle_results FOR EACH ROW EXECUTE FUNCTION guard_draw();
CREATE FUNCTION protect_closed_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (OLD.state='COMPLETED' AND NEW.state<>'COMPLETED') OR (OLD.state='READY_TO_DRAW' AND NEW.state NOT IN ('READY_TO_DRAW','COMPLETED')) OR
 (OLD.state='RECONCILING' AND NEW.state NOT IN ('RECONCILING','READY_TO_DRAW')) THEN RAISE EXCEPTION 'No reopening'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER terminal_draw BEFORE UPDATE OF state ON raffle_events FOR EACH ROW EXECUTE FUNCTION protect_closed_state();
CREATE FUNCTION freeze_issued() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT FROM raffle_snapshots WHERE event_id=NEW.event_id) THEN RAISE EXCEPTION 'Frozen event'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER frozen_numbers BEFORE INSERT OR UPDATE ON raffle_tickets FOR EACH ROW EXECUTE FUNCTION freeze_issued();
CREATE TRIGGER frozen_rights BEFORE INSERT OR UPDATE ON ticket_entitlements FOR EACH ROW EXECUTE FUNCTION freeze_issued();
CREATE TRIGGER frozen_approval BEFORE INSERT ON payment_approvals FOR EACH ROW EXECUTE FUNCTION freeze_issued();
CREATE TABLE catalog_origins(natural_key text PRIMARY KEY,resource text NOT NULL,resource_id uuid NOT NULL,source text NOT NULL,url text,market text,model_year int,checked_on date NOT NULL,imported_at timestamptz NOT NULL DEFAULT clock_timestamp(),UNIQUE(resource,resource_id));
`,
      { transaction },
    );
  });
}
export async function down({ context }: Migration) {
  await context.sequelize.transaction(async (transaction) => {
    await context.sequelize.query(
      `
LOCK TABLE raffle_snapshots,raffle_closing_log,catalog_origins IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN IF EXISTS(SELECT FROM raffle_snapshots) OR EXISTS(SELECT FROM raffle_closing_log) OR EXISTS(SELECT FROM catalog_origins) THEN RAISE EXCEPTION 'Protected history'; END IF; END $$;
DROP TRIGGER terminal_draw ON raffle_events;
DROP FUNCTION protect_closed_state();
DROP TRIGGER frozen_numbers ON raffle_tickets;
DROP TRIGGER frozen_rights ON ticket_entitlements;
DROP TRIGGER frozen_approval ON payment_approvals;
DROP TABLE raffle_results,raffle_eligible,raffle_snapshots,raffle_closing_log,catalog_origins;
DROP FUNCTION guard_draw(),freeze_issued();
ALTER TABLE raffle_tickets DROP CONSTRAINT snapshot_ticket;
ALTER TABLE raffle_prizes DROP CONSTRAINT award_prize;
`,
      { transaction },
    );
  });
}
