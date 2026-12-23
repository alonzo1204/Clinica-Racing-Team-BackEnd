import type { QueryInterface } from "sequelize";
type Migration = { context: QueryInterface };
export async function up({ context }: Migration) {
  await context.sequelize.transaction(async (transaction) => {
    await context.sequelize.query(
      `
ALTER TABLE raffle_events ADD ticket_width int CHECK(ticket_width BETWEEN length(number_to::text) AND 20);
ALTER TABLE purchases ADD CONSTRAINT ticket_owner UNIQUE(id,event_id,participant_id,units);
CREATE TABLE raffle_ticket_pools(event_id uuid PRIMARY KEY REFERENCES raffle_events, generated int NOT NULL DEFAULT 0 CHECK(generated>=0),created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE ticket_swaps(event_id uuid REFERENCES raffle_ticket_pools, pos int NOT NULL, value int NOT NULL, PRIMARY KEY(event_id,pos));
CREATE TABLE raffle_ticket_blocks(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),event_id uuid NOT NULL REFERENCES raffle_ticket_pools,
start_index int NOT NULL CHECK(start_index>=0),quantity int NOT NULL CHECK(quantity>0),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),UNIQUE(event_id,start_index),UNIQUE(event_id,id));
CREATE TABLE ticket_entitlements(purchase_id uuid PRIMARY KEY,event_id uuid NOT NULL,participant_id uuid NOT NULL,units int NOT NULL,
FOREIGN KEY(purchase_id,event_id,participant_id,units) REFERENCES purchases(id,event_id,participant_id,units),
created_at timestamptz NOT NULL DEFAULT clock_timestamp(),issued_at timestamptz,
emitted int NOT NULL DEFAULT 0 CHECK(emitted BETWEEN 0 AND units),
status text GENERATED ALWAYS AS (CASE WHEN emitted=units THEN 'ISSUED' ELSE 'PENDING_ISSUANCE' END) STORED,
CHECK((emitted=units)=(issued_at IS NOT NULL)),UNIQUE(event_id,purchase_id));
CREATE INDEX ticket_pending ON ticket_entitlements(event_id,created_at,purchase_id) WHERE issued_at IS NULL;
CREATE TABLE ticket_generation_batches(id uuid PRIMARY KEY,event_id uuid NOT NULL,purchase_id uuid NOT NULL,quantity int NOT NULL CHECK(quantity BETWEEN 1 AND 1000),
FOREIGN KEY(event_id,purchase_id) REFERENCES ticket_entitlements(event_id,purchase_id),UNIQUE(event_id,purchase_id,id),
created_at timestamptz NOT NULL DEFAULT clock_timestamp(),completed_at timestamptz,
status text GENERATED ALWAYS AS (CASE WHEN completed_at IS NULL THEN 'PENDING' ELSE 'COMPLETED' END) STORED);
CREATE UNIQUE INDEX ticket_batch_waiting ON ticket_generation_batches(purchase_id) WHERE completed_at IS NULL;
CREATE INDEX ticket_batch_history ON ticket_generation_batches(event_id,created_at,id);
CREATE TABLE raffle_tickets(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),event_id uuid NOT NULL REFERENCES raffle_ticket_pools,
position int NOT NULL CHECK(position>=0),number int NOT NULL,code text NOT NULL,block_id uuid,batch_id uuid,
purchase_id uuid,participant_id uuid,units int,ordinal int CHECK(ordinal BETWEEN 1 AND units),
created_at timestamptz NOT NULL DEFAULT clock_timestamp(),assigned_at timestamptz,
status text GENERATED ALWAYS AS (CASE WHEN assigned_at IS NULL THEN 'AVAILABLE' ELSE 'ASSIGNED' END) STORED,
CHECK(num_nonnulls(purchase_id,participant_id,units,ordinal,assigned_at) IN (0,5)),
CHECK(num_nonnulls(block_id,batch_id)=1 AND (batch_id IS NULL OR purchase_id IS NOT NULL)),
FOREIGN KEY(event_id,block_id) REFERENCES raffle_ticket_blocks(event_id,id),
FOREIGN KEY(event_id,purchase_id,batch_id) REFERENCES ticket_generation_batches(event_id,purchase_id,id),
FOREIGN KEY(purchase_id,event_id,participant_id,units) REFERENCES purchases(id,event_id,participant_id,units),
UNIQUE(event_id,position),UNIQUE(event_id,number),UNIQUE(event_id,code),UNIQUE(purchase_id,ordinal));
CREATE INDEX ticket_available ON raffle_tickets(event_id,position) WHERE assigned_at IS NULL;
CREATE INDEX ticket_batch_members ON raffle_tickets(batch_id) WHERE batch_id IS NOT NULL;
CREATE FUNCTION require_ticket_approval() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
IF NEW.purchase_id IS NOT NULL AND NOT EXISTS(
 SELECT FROM purchases p JOIN purchase_reservations r ON r.purchase_id=p.id JOIN payment_attempts a ON a.purchase_id=p.id
 WHERE p.id=NEW.purchase_id AND p.event_id=NEW.event_id AND p.status='CONFIRMED' AND r.committed_at IS NOT NULL AND a.status='APPROVED'
) THEN RAISE EXCEPTION 'Approval required'; END IF;
RETURN NEW;
END $$;
CREATE TRIGGER ticket_approval BEFORE INSERT OR UPDATE ON raffle_tickets FOR EACH ROW EXECUTE FUNCTION require_ticket_approval();
CREATE TRIGGER entitlement_approval BEFORE INSERT OR UPDATE ON ticket_entitlements FOR EACH ROW EXECUTE FUNCTION require_ticket_approval();
CREATE FUNCTION guard_ticket() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE e raffle_events%ROWTYPE;
BEGIN
IF TG_OP='DELETE' OR (TG_OP='UPDATE' AND (OLD.assigned_at IS NOT NULL OR NEW.assigned_at IS NULL OR
ROW(OLD.id,OLD.event_id,OLD.position,OLD.number,OLD.code,OLD.block_id,OLD.created_at) IS DISTINCT FROM
ROW(NEW.id,NEW.event_id,NEW.position,NEW.number,NEW.code,NEW.block_id,NEW.created_at))) THEN RAISE EXCEPTION 'Immutable ticket'; END IF;
SELECT * INTO STRICT e FROM raffle_events WHERE id=NEW.event_id;
IF NEW.position>=e.capacity OR NEW.number NOT BETWEEN e.number_from AND e.number_to OR
(e.ticket_mode='LEGACY')<>(NEW.batch_id IS NOT NULL) OR NEW.code<>lpad(NEW.number::text,coalesce(e.ticket_width,length(e.number_to::text)),'0')
THEN RAISE EXCEPTION 'Invalid ticket'; END IF;
RETURN NEW;
END $$;
CREATE TRIGGER ticket_guard BEFORE INSERT OR UPDATE OR DELETE ON raffle_tickets FOR EACH ROW EXECUTE FUNCTION guard_ticket();
CREATE FUNCTION freeze_width() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
IF OLD.ticket_width IS DISTINCT FROM NEW.ticket_width AND (OLD.state<>'DRAFT' OR OLD.published) THEN RAISE EXCEPTION 'Frozen width'; END IF;
RETURN NEW;
END $$;
CREATE TRIGGER ticket_width_guard BEFORE UPDATE ON raffle_events FOR EACH ROW EXECUTE FUNCTION freeze_width();
`,
      { transaction },
    );
  });
}
export async function down({ context }: Migration) {
  await context.sequelize.transaction(async (transaction) => {
    await context.sequelize.query(
      `
LOCK TABLE raffle_events,raffle_ticket_pools,ticket_entitlements IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN IF EXISTS(SELECT FROM raffle_ticket_pools) OR EXISTS(SELECT FROM ticket_entitlements) OR EXISTS(SELECT FROM raffle_events WHERE ticket_width IS NOT NULL)
OR EXISTS(SELECT FROM audit_logs WHERE resource_type LIKE 'ticket_%') THEN RAISE EXCEPTION 'Ticket history protected'; END IF; END $$;
DROP TRIGGER ticket_width_guard ON raffle_events;
DROP FUNCTION freeze_width();
DROP TABLE raffle_tickets,ticket_generation_batches,ticket_entitlements,raffle_ticket_blocks,ticket_swaps,raffle_ticket_pools;
DROP FUNCTION guard_ticket(), require_ticket_approval();
ALTER TABLE purchases DROP CONSTRAINT ticket_owner;
ALTER TABLE raffle_events DROP COLUMN ticket_width;
`,
      { transaction },
    );
  });
}
