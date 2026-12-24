import type { QueryInterface } from "sequelize";
type Migration = { context: QueryInterface };
// Additive: audited voiding of unconsumed movements (owner approval, BE-MP-18),
// append-only financial and audit history.
const appendOnly = [
  "audit_logs",
  "security_events",
  "payment_approvals",
  "payment_decisions",
  "payment_movement_voids",
];
const noDelete = [
  "payment_movements",
  "payment_reconciliation_cases",
  "domain_events",
];
const each = (tables: string[], sql: (table: string) => string) =>
  tables.map(sql).join("\n");
export async function up({ context }: Migration) {
  await context.sequelize.transaction(async (transaction) => {
    await context.sequelize.query(
      `
ALTER TABLE payment_movements DROP CONSTRAINT payment_movements_status_check,
ADD CONSTRAINT payment_movements_status_check CHECK(status IN ('UNMATCHED','REVIEW','CONSUMED','VOIDED'));
CREATE TABLE payment_movement_voids(movement_id uuid PRIMARY KEY REFERENCES payment_movements,
actor_id uuid NOT NULL REFERENCES admins,
reason text NOT NULL CHECK(reason IN ('WRONG_AMOUNT','WRONG_REFERENCE','WRONG_DESTINATION','WRONG_DATE','DUPLICATE_ENTRY','NOT_IN_STATEMENT')),
note text NOT NULL CHECK(length(note) BETWEEN 10 AND 200),
original_scope text NOT NULL,previous_status text NOT NULL CHECK(previous_status IN ('UNMATCHED','REVIEW')),
request_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp());
-- Room for audited manual retries after a provider outage or a bad key.
ALTER TABLE notification_deliveries DROP CONSTRAINT notification_deliveries_attempts_check,
ADD CONSTRAINT notification_deliveries_attempts_check CHECK(attempts BETWEEN 0 AND 10);
ALTER TABLE notification_attempts DROP CONSTRAINT notification_attempts_ordinal_check,
ADD CONSTRAINT notification_attempts_ordinal_check CHECK(ordinal BETWEEN 1 AND 10);
INSERT INTO permissions VALUES ('payment.void');
INSERT INTO role_permissions VALUES ('owner','payment.void');
CREATE FUNCTION crt_protected_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Protected history: % on %',TG_OP,TG_TABLE_NAME USING ERRCODE='integrity_constraint_violation'; END $$;
${each(appendOnly, (t) => `CREATE TRIGGER crt_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON ${t} FOR EACH STATEMENT EXECUTE FUNCTION crt_protected_history();`)}
${each(noDelete, (t) => `CREATE TRIGGER crt_no_delete BEFORE DELETE OR TRUNCATE ON ${t} FOR EACH STATEMENT EXECUTE FUNCTION crt_protected_history();`)}
-- Consumed and voided movements are final, and recorded facts never change.
CREATE FUNCTION crt_movement_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
IF OLD.status IN ('CONSUMED','VOIDED')
OR ROW(NEW.id,NEW.source,NEW.external_id,NEW.reference,NEW.channel,NEW.destination,NEW.method_id,NEW.amount,NEW.currency,NEW.operation_at,NEW.received_at,NEW.evidence_ref,NEW.verified_by)
IS DISTINCT FROM ROW(OLD.id,OLD.source,OLD.external_id,OLD.reference,OLD.channel,OLD.destination,OLD.method_id,OLD.amount,OLD.currency,OLD.operation_at,OLD.received_at,OLD.evidence_ref,OLD.verified_by)
OR (NEW.scope<>OLD.scope AND NEW.status<>'VOIDED')
OR (NEW.status='VOIDED' AND NOT EXISTS(SELECT FROM payment_movement_voids v WHERE v.movement_id=NEW.id))
THEN RAISE EXCEPTION 'Protected movement' USING ERRCODE='integrity_constraint_violation'; END IF;
RETURN NEW; END $$;
CREATE TRIGGER crt_movement_guard BEFORE UPDATE ON payment_movements FOR EACH ROW EXECUTE FUNCTION crt_movement_guard();
-- Holds even for an older application version running during a rollout.
CREATE FUNCTION crt_reject_voided() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
IF EXISTS(SELECT FROM payment_movement_voids v WHERE v.movement_id=NEW.movement_id)
THEN RAISE EXCEPTION 'Voided movement' USING ERRCODE='integrity_constraint_violation'; END IF;
RETURN NEW; END $$;
CREATE TRIGGER crt_reject_voided BEFORE INSERT ON payment_approvals FOR EACH ROW EXECUTE FUNCTION crt_reject_voided();
`,
      { transaction },
    );
  });
}
export async function down({ context }: Migration) {
  await context.sequelize.transaction(async (transaction) => {
    await context.sequelize.query(
      `
LOCK TABLE payment_movements,payment_movement_voids,role_permissions IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN IF EXISTS(SELECT FROM payment_movement_voids) OR EXISTS(SELECT FROM role_permissions WHERE permission='payment.void' AND role<>'owner')
THEN RAISE EXCEPTION 'Financial history protected'; END IF; END $$;
DROP TRIGGER crt_reject_voided ON payment_approvals;
DROP TRIGGER crt_movement_guard ON payment_movements;
${each(appendOnly, (t) => `DROP TRIGGER crt_append_only ON ${t};`)}
${each(noDelete, (t) => `DROP TRIGGER crt_no_delete ON ${t};`)}
DROP FUNCTION crt_reject_voided(),crt_movement_guard(),crt_protected_history();
DROP TABLE payment_movement_voids;
DELETE FROM role_permissions WHERE permission='payment.void';
DELETE FROM permissions WHERE code='payment.void';
ALTER TABLE notification_deliveries DROP CONSTRAINT notification_deliveries_attempts_check,
ADD CONSTRAINT notification_deliveries_attempts_check CHECK(attempts BETWEEN 0 AND 3);
ALTER TABLE notification_attempts DROP CONSTRAINT notification_attempts_ordinal_check,
ADD CONSTRAINT notification_attempts_ordinal_check CHECK(ordinal BETWEEN 1 AND 3);
ALTER TABLE payment_movements DROP CONSTRAINT payment_movements_status_check,
ADD CONSTRAINT payment_movements_status_check CHECK(status IN ('UNMATCHED','REVIEW','CONSUMED'));
`,
      { transaction },
    );
  });
}
