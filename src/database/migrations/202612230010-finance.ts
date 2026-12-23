import type { QueryInterface } from "sequelize";
type Migration = { context: QueryInterface };
const permissions =
  "'finance.read','payment.verify','payment.approve','payment.reconcile'";
export async function up({ context }: Migration) {
  await context.sequelize.transaction(async (transaction) => {
    await context.sequelize.query(
      `
INSERT INTO permissions VALUES ('finance.read'),('payment.verify'),('payment.approve'),('payment.reconcile');
INSERT INTO role_permissions SELECT 'owner',code FROM permissions WHERE code IN (${permissions});
ALTER TABLE payment_attempts ADD CONSTRAINT financial_attempt UNIQUE(id,purchase_id,event_id,method_id,expected,currency);
CREATE INDEX financial_references ON payment_attempts(upper(reference),method_id);
CREATE INDEX receipt_hashes ON media_assets(checksum) WHERE purpose='receipt';
CREATE TABLE payment_movements(
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),source text NOT NULL CHECK(source IN ('MANUAL','TEST_FEED')),
external_id text NOT NULL,reference text NOT NULL CHECK(reference=upper(trim(reference)) AND reference<>''),
channel text NOT NULL,destination text NOT NULL,method_id uuid NOT NULL REFERENCES payment_methods,amount numeric(24,2) NOT NULL CHECK(amount>0),currency char(3) NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
operation_at timestamptz NOT NULL,received_at timestamptz NOT NULL DEFAULT clock_timestamp(),evidence_ref text NOT NULL,
verified_by uuid REFERENCES admins,verification text NOT NULL DEFAULT 'VERIFIED' CHECK(verification IN ('OBSERVED','VERIFIED')),
status text NOT NULL DEFAULT 'UNMATCHED' CHECK(status IN ('UNMATCHED','REVIEW','CONSUMED')),
version int NOT NULL DEFAULT 1 CHECK(version>0),UNIQUE(source,external_id),
CHECK((source='MANUAL')=(verified_by IS NOT NULL)),UNIQUE(id,method_id,amount,currency,reference,channel,destination));
CREATE INDEX movement_reference ON payment_movements(reference,destination);
CREATE INDEX movement_recent ON payment_movements(status,received_at,id);
CREATE TABLE payment_approvals(
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),purchase_id uuid NOT NULL UNIQUE,event_id uuid NOT NULL,attempt_id uuid NOT NULL UNIQUE,movement_id uuid NOT NULL UNIQUE,
method_id uuid NOT NULL,amount numeric(24,2) NOT NULL,currency char(3) NOT NULL,reference text NOT NULL,channel text NOT NULL,destination text NOT NULL,receipt_checksum text NOT NULL UNIQUE,
mode text NOT NULL CHECK(mode IN ('MANUAL','AUTOMATIC')),actor_id uuid REFERENCES admins,reason text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
CHECK((mode='MANUAL')=(actor_id IS NOT NULL)),UNIQUE(channel,destination,reference),UNIQUE(purchase_id,event_id),
FOREIGN KEY(attempt_id,purchase_id,event_id,method_id,amount,currency) REFERENCES payment_attempts(id,purchase_id,event_id,method_id,expected,currency),
FOREIGN KEY(movement_id,method_id,amount,currency,reference,channel,destination) REFERENCES payment_movements(id,method_id,amount,currency,reference,channel,destination));
CREATE INDEX approvals_event ON payment_approvals(event_id,currency);
CREATE TABLE payment_reconciliation_cases(
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),movement_id uuid NOT NULL REFERENCES payment_movements,purchase_id uuid REFERENCES purchases,attempt_id uuid REFERENCES payment_attempts,
reason text NOT NULL,priority int NOT NULL DEFAULT 1,detected_at timestamptz NOT NULL DEFAULT clock_timestamp(),status text NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','REVIEWING','RESOLVED')),
assignee uuid REFERENCES admins,resolution text,version int NOT NULL DEFAULT 1,
UNIQUE NULLS NOT DISTINCT(movement_id,purchase_id,attempt_id,reason));
CREATE INDEX reconciliation_queue ON payment_reconciliation_cases(status,priority DESC,detected_at,id);
CREATE TABLE payment_decisions(id uuid PRIMARY KEY,payload_hash text NOT NULL,movement_id uuid NOT NULL REFERENCES payment_movements,result jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE domain_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),kind text NOT NULL CHECK(kind='PURCHASE_CONFIRMED'),purchase_id uuid NOT NULL,event_id uuid NOT NULL,
ticket_mode text NOT NULL CHECK(ticket_mode IN ('INCREMENTAL_POOL','LEGACY')),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),status text NOT NULL DEFAULT 'PENDING',
dedup_key text NOT NULL UNIQUE,UNIQUE(kind,purchase_id),FOREIGN KEY(purchase_id,event_id) REFERENCES payment_approvals(purchase_id,event_id));
CREATE INDEX domain_pending ON domain_events(created_at,id) WHERE status='PENDING';
`,
      { transaction },
    );
  });
}
export async function down({ context }: Migration) {
  await context.sequelize.transaction(async (transaction) => {
    await context.sequelize.query(
      `
LOCK TABLE payment_movements,role_permissions IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN IF EXISTS(SELECT FROM payment_movements) OR EXISTS(SELECT FROM role_permissions WHERE permission IN (${permissions}) AND role<>'owner')
THEN RAISE EXCEPTION 'Financial history protected'; END IF; END $$;
DROP TABLE domain_events,payment_decisions,payment_reconciliation_cases,payment_approvals,payment_movements;
DROP INDEX financial_references,receipt_hashes;
ALTER TABLE payment_attempts DROP CONSTRAINT financial_attempt;
DELETE FROM role_permissions WHERE permission IN (${permissions});
DELETE FROM permissions WHERE code IN (${permissions});
`,
      { transaction },
    );
  });
}
