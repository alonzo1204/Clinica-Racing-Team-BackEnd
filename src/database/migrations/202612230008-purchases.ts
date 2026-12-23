import type { QueryInterface } from "sequelize";
type Migration = { context: QueryInterface };
const meta = `id uuid PRIMARY KEY DEFAULT gen_random_uuid(),version int NOT NULL DEFAULT 1 CHECK(version>0),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp()`;
const permissions =
  "'customer.read','participant.read','purchase.read','purchase.manage','payment.method.read','payment.method.manage','payment.evidence.read'";
const purposes =
  "'branding','banner','service','gallery','product','motorcycle','prize','receipt','raffle'";
export async function up({ context }: Migration) {
  const db = context.sequelize;
  await db.transaction(async (transaction) => {
    await db.query(
      `
 CREATE TABLE customers(${meta},first_name text NOT NULL,last_name text NOT NULL,country char(2) NOT NULL,
 document_type text,document_number text,phone text,email text NOT NULL,
 CHECK((document_type IS NULL)=(document_number IS NULL)),email_verified_at timestamptz,phone_verified_at timestamptz,
 CHECK(phone_verified_at IS NULL OR phone IS NOT NULL));
 CREATE TABLE customer_accounts(${meta},customer_id uuid NOT NULL UNIQUE REFERENCES customers,email text NOT NULL UNIQUE,password_hash text NOT NULL);
 CREATE TABLE customer_auth_sessions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),customer_id uuid NOT NULL REFERENCES customer_accounts(customer_id),
 family_id uuid NOT NULL,refresh_digest text NOT NULL UNIQUE,expires_at timestamptz NOT NULL,idle_until timestamptz NOT NULL CHECK(idle_until<=expires_at),
 rotated_at timestamptz,revoked_at timestamptz,created_at timestamptz NOT NULL DEFAULT clock_timestamp());
 CREATE UNIQUE INDEX customer_generation ON customer_auth_sessions(family_id) WHERE rotated_at IS NULL;
 CREATE INDEX customer_sessions ON customer_auth_sessions(customer_id,family_id);
 CREATE TABLE guest_sessions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),token_digest text NOT NULL UNIQUE,event_id uuid NOT NULL REFERENCES raffle_events,
 expires_at timestamptz NOT NULL,revoked_at timestamptz,UNIQUE(id,event_id));
 CREATE TABLE participants(${meta},customer_id uuid NOT NULL REFERENCES customers,event_id uuid NOT NULL REFERENCES raffle_events,
 UNIQUE(event_id,customer_id),UNIQUE(id,event_id,customer_id));
 CREATE TABLE payment_methods(${meta},name text NOT NULL,kind text NOT NULL CHECK(kind IN ('YAPE','PLIN','BANK_TRANSFER','OTHER_MANUAL')),
 currency char(3) NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),holder text NOT NULL,destination text NOT NULL,instructions text NOT NULL,
 qr_id uuid REFERENCES media_assets,active boolean NOT NULL DEFAULT false,position int NOT NULL CHECK(position>=0));
 CREATE TABLE purchase_policies(event_id uuid PRIMARY KEY REFERENCES raffle_events,version int NOT NULL DEFAULT 1 CHECK(version>0),
 min_units int NOT NULL CHECK(min_units>0),max_units int NOT NULL CHECK(max_units>=min_units),
 duration_minutes int NOT NULL CHECK(duration_minutes BETWEEN 1 AND 1440),active_limit int NOT NULL CHECK(active_limit BETWEEN 1 AND 100),
 expiry_policy text NOT NULL CHECK(expiry_policy='RELEASE_UNPAID'),require_phone boolean NOT NULL,require_document boolean NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp());
 CREATE TABLE raffle_payment_methods(event_id uuid NOT NULL REFERENCES purchase_policies,method_id uuid NOT NULL REFERENCES payment_methods,PRIMARY KEY(event_id,method_id));
 CREATE TABLE purchases(${meta},code uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),event_id uuid NOT NULL REFERENCES purchase_policies,
 participant_id uuid NOT NULL,customer_id uuid NOT NULL,account_customer_id uuid REFERENCES customer_accounts(customer_id),
 guest_id uuid UNIQUE,FOREIGN KEY(guest_id,event_id) REFERENCES guest_sessions(id,event_id),
 CHECK(guest_id IS NOT NULL OR (account_customer_id IS NOT NULL AND customer_id=account_customer_id)),
 FOREIGN KEY(participant_id,event_id,customer_id) REFERENCES participants(id,event_id,customer_id),
 units int NOT NULL CHECK(units>0),unit_price numeric(14,2) NOT NULL CHECK(unit_price>0),currency char(3) NOT NULL,
 total numeric(24,2) GENERATED ALWAYS AS (units*unit_price) STORED,
 event_version int NOT NULL,policy_version int NOT NULL,terms_id uuid NOT NULL,FOREIGN KEY(event_id,terms_id) REFERENCES raffle_terms_versions(event_id,id),
 accepted_at timestamptz NOT NULL,expires_at timestamptz NOT NULL CHECK(expires_at>accepted_at),
 status text NOT NULL DEFAULT 'PENDING_PAYMENT' CHECK(status IN ('PENDING_PAYMENT','UNDER_REVIEW','PAYMENT_REJECTED','EXPIRED','CANCELLED','CONFIRMED')),
 actor_key text NOT NULL,idempotency_key uuid NOT NULL,payload_digest text NOT NULL,UNIQUE(actor_key,idempotency_key),UNIQUE(id,event_id),UNIQUE(id,event_id,total,currency));
 CREATE INDEX purchases_expiry ON purchases(event_id,expires_at) WHERE status IN ('PENDING_PAYMENT','PAYMENT_REJECTED');
 CREATE INDEX purchases_event_recent ON purchases(event_id,created_at DESC,id);
 CREATE INDEX purchases_owned ON purchases(account_customer_id,created_at DESC,id);
 CREATE TABLE purchase_reservations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),purchase_id uuid NOT NULL UNIQUE,event_id uuid NOT NULL,
 FOREIGN KEY(purchase_id,event_id) REFERENCES purchases(id,event_id),released_at timestamptz,committed_at timestamptz,
 CHECK(num_nonnulls(released_at,committed_at)<=1));
 CREATE INDEX reservations_live ON purchase_reservations(event_id,purchase_id) WHERE released_at IS NULL;
 ALTER TABLE media_assets ALTER COLUMN created_by DROP NOT NULL, ADD COLUMN receipt_purchase_id uuid REFERENCES purchases,
 ADD CONSTRAINT asset_creator CHECK((created_by IS NOT NULL AND receipt_purchase_id IS NULL) OR (created_by IS NULL AND receipt_purchase_id IS NOT NULL AND purpose='receipt')),
 ADD CONSTRAINT receipt_owner UNIQUE(id,receipt_purchase_id),DROP CONSTRAINT media_assets_purpose_check,
 ADD CONSTRAINT media_assets_purpose_check CHECK(purpose IN (${purposes},'payment_qr'));
 CREATE TABLE payment_attempts(${meta},purchase_id uuid NOT NULL,event_id uuid NOT NULL,method_id uuid NOT NULL,
 FOREIGN KEY(purchase_id,event_id,expected,currency) REFERENCES purchases(id,event_id,total,currency),FOREIGN KEY(event_id,method_id) REFERENCES raffle_payment_methods,
 destination_snapshot jsonb NOT NULL,expected numeric(24,2) NOT NULL,declared numeric(24,2) NOT NULL CHECK(declared=expected AND declared>0),currency char(3) NOT NULL,
 reference text NOT NULL,operation_at timestamptz NOT NULL,receipt_id uuid NOT NULL UNIQUE,FOREIGN KEY(receipt_id,purchase_id) REFERENCES media_assets(id,receipt_purchase_id),
 submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),status text NOT NULL DEFAULT 'SUBMITTED' CHECK(status IN ('SUBMITTED','UNDER_REVIEW','REJECTED','APPROVED')),reason text);
 CREATE UNIQUE INDEX one_open_attempt ON payment_attempts(purchase_id) WHERE status IN ('SUBMITTED','UNDER_REVIEW','APPROVED');
 CREATE INDEX attempts_history ON payment_attempts(purchase_id,submitted_at DESC);
 ALTER VIEW media_references RENAME TO media_references_before_purchases;
 CREATE VIEW media_references AS SELECT media_id FROM media_references_before_purchases UNION ALL SELECT qr_id FROM payment_methods WHERE qr_id IS NOT NULL UNION ALL SELECT receipt_id FROM payment_attempts;
 INSERT INTO permissions VALUES ('customer.read'),('participant.read'),('purchase.read'),('purchase.manage'),('payment.method.read'),('payment.method.manage'),('payment.evidence.read');
 INSERT INTO role_permissions SELECT 'owner',code FROM permissions WHERE code IN (${permissions});
 INSERT INTO role_permissions VALUES ('auditor','purchase.read'),('auditor','payment.method.read');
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
 LOCK TABLE customers,guest_sessions,purchase_policies,payment_methods,purchases,media_assets,role_permissions IN ACCESS EXCLUSIVE MODE;
 DO $$ BEGIN
 IF EXISTS(SELECT FROM customers) OR EXISTS(SELECT FROM guest_sessions) OR EXISTS(SELECT FROM purchase_policies) OR EXISTS(SELECT FROM payment_methods)
 OR EXISTS(SELECT FROM media_assets WHERE purpose='payment_qr') OR EXISTS(SELECT FROM verification_challenges WHERE subject LIKE 'customer:%')
 OR EXISTS(SELECT FROM audit_logs WHERE resource_type IN ('customer','purchase','purchase_policy','payment_method','payment_attempt','participant'))
 THEN RAISE EXCEPTION 'Purchase data or history present'; END IF;
 END $$;
 DELETE FROM role_permissions WHERE (role='owner' AND permission IN (${permissions})) OR (role='auditor' AND permission IN ('purchase.read','payment.method.read'));
 DELETE FROM permissions WHERE code IN (${permissions});
 DROP VIEW media_references;
 ALTER VIEW media_references_before_purchases RENAME TO media_references;
 DROP TABLE payment_attempts;
 ALTER TABLE media_assets DROP CONSTRAINT receipt_owner,DROP CONSTRAINT asset_creator,DROP COLUMN receipt_purchase_id,ALTER COLUMN created_by SET NOT NULL,
 DROP CONSTRAINT media_assets_purpose_check,ADD CONSTRAINT media_assets_purpose_check CHECK(purpose IN (${purposes}));
 DROP TABLE purchase_reservations,purchases,raffle_payment_methods,payment_methods,purchase_policies,participants,guest_sessions,customer_auth_sessions,customer_accounts,customers;
 `,
      { transaction },
    );
  });
}
