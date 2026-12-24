import type { QueryInterface } from "sequelize";
type Migration = { context: QueryInterface };
export async function up({ context }: Migration) {
  await context.sequelize.transaction(async (transaction) => {
    await context.sequelize.query(
      `
INSERT INTO permissions VALUES ('delivery.read'),('delivery.manage');
INSERT INTO role_permissions VALUES ('owner','delivery.read'),('owner','delivery.manage');
CREATE TABLE purchase_access_grants(
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),purchase_id uuid NOT NULL REFERENCES purchases,
purpose text NOT NULL DEFAULT 'GUEST_TICKET_ACCESS' CHECK(purpose='GUEST_TICKET_ACCESS'),
scope text NOT NULL DEFAULT 'READ_RESEND' CHECK(scope='READ_RESEND'),token_digest text NOT NULL UNIQUE,
created_at timestamptz NOT NULL DEFAULT clock_timestamp(),expires_at timestamptz NOT NULL,revoked_at timestamptz,CHECK(expires_at>created_at));
CREATE UNIQUE INDEX active_purchase_grant ON purchase_access_grants(purchase_id) WHERE revoked_at IS NULL;
ALTER TABLE domain_events ADD CONSTRAINT delivery_purchase UNIQUE(id,purchase_id);
CREATE TABLE notification_deliveries(
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),domain_event_id uuid NOT NULL,purchase_id uuid NOT NULL,
FOREIGN KEY(domain_event_id,purchase_id) REFERENCES domain_events(id,purchase_id),
kind text NOT NULL CHECK(kind IN ('PURCHASE_CONFIRMED','TICKETS_AVAILABLE','LEGACY_ENTITLEMENT','LEGACY_AVAILABLE','RESEND')),
channel text NOT NULL DEFAULT 'EMAIL' CHECK(channel IN ('EMAIL','SMS')),template_version int NOT NULL DEFAULT 1 CHECK(template_version=1),
dedup_key text NOT NULL UNIQUE,status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','SENDING','DISABLED','TEMPORARY','PERMANENT','UNCERTAIN','SENT')),
attempts int NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),next_attempt_at timestamptz DEFAULT clock_timestamp(),sent_at timestamptz,
created_at timestamptz NOT NULL DEFAULT clock_timestamp(),version int NOT NULL DEFAULT 1,lease_until timestamptz,
CHECK((status='SENDING')=(lease_until IS NOT NULL)),CHECK((status='SENT')=(sent_at IS NOT NULL)));
CREATE INDEX delivery_due ON notification_deliveries(next_attempt_at,id) WHERE status IN ('PENDING','TEMPORARY');
CREATE INDEX delivery_purchase_history ON notification_deliveries(purchase_id,created_at DESC);
CREATE INDEX delivery_status ON notification_deliveries(status,created_at,id);
CREATE TABLE notification_attempts(
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),delivery_id uuid NOT NULL REFERENCES notification_deliveries,ordinal int NOT NULL CHECK(ordinal BETWEEN 1 AND 3),
started_at timestamptz NOT NULL DEFAULT clock_timestamp(),finished_at timestamptz,external_id varchar(100),
outcome text CHECK(outcome IN ('TEMPORARY','PERMANENT','UNCERTAIN','SENT')),UNIQUE(delivery_id,ordinal),CHECK((finished_at IS NULL)=(outcome IS NULL)));
`,
      { transaction },
    );
  });
}
export async function down({ context }: Migration) {
  await context.sequelize.transaction(async (transaction) => {
    await context.sequelize.query(
      `
LOCK TABLE purchase_access_grants,notification_deliveries,role_permissions IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN IF EXISTS(SELECT FROM purchase_access_grants) OR EXISTS(SELECT FROM notification_deliveries)
OR EXISTS(SELECT FROM audit_logs WHERE resource_type IN ('purchase_access','notification_delivery'))
OR EXISTS(SELECT FROM role_permissions WHERE permission IN ('delivery.read','delivery.manage') AND role<>'owner')
THEN RAISE EXCEPTION 'Delivery history protected'; END IF; END $$;
DROP TABLE notification_attempts,notification_deliveries,purchase_access_grants;
ALTER TABLE domain_events DROP CONSTRAINT delivery_purchase;
DELETE FROM role_permissions WHERE permission IN ('delivery.read','delivery.manage');
DELETE FROM permissions WHERE code IN ('delivery.read','delivery.manage');
`,
      { transaction },
    );
  });
}
