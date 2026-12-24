import type { QueryInterface } from "sequelize";
type Migration = { context: QueryInterface };
const oldKinds =
  "'PURCHASE_WITHOUT_PARTICIPATION','CAPACITY_MISMATCH','LEGACY_PENDING','DOMAIN_EVENT_STALLED','JOB_ABANDONED','NOTIFICATION_UNCERTAIN','MEDIA_UNAVAILABLE','AUTOMATION_DELAYED','FINANCIAL_CASE_OPEN'";
const newKinds =
  "'AUTOMATION_FAILED','AUTOMATION_UNCERTAIN','WORKER_UNAVAILABLE','SCHEDULER_UNAVAILABLE','PROVIDER_OUTAGE','RECONCILIATION_UNCERTAIN'";
export async function up({ context }: Migration) {
  await context.sequelize.transaction(async (transaction) => {
    await context.sequelize.query(
      `
ALTER TABLE automation_incidents DROP CONSTRAINT automation_incidents_kind_check,DROP CONSTRAINT automation_incidents_severity_check;
UPDATE automation_incidents SET severity=CASE severity WHEN 'LOW' THEN 'INFO' WHEN 'MEDIUM' THEN 'WARNING' ELSE 'ERROR' END;
ALTER TABLE automation_incidents
ADD CONSTRAINT automation_incidents_kind_check CHECK(kind IN (${oldKinds},${newKinds})),
ADD CONSTRAINT automation_incidents_severity_check CHECK(severity IN ('INFO','WARNING','ERROR','CRITICAL')),
ADD COLUMN fingerprint text GENERATED ALWAYS AS (kind||':'||reference) STORED,
ADD COLUMN automation_code text REFERENCES automation_definitions,
ADD COLUMN provider text CHECK(provider ~ '^[A-Z_]{2,30}$'),
ADD COLUMN correlation_id uuid,
ADD COLUMN acknowledged_at timestamptz,
ADD COLUMN acknowledged_by uuid REFERENCES admins,
ADD COLUMN resolution_note text CHECK(length(resolution_note) BETWEEN 3 AND 160),
ADD COLUMN notify text CHECK(notify IN ('OPENED','REOPENED','ESCALATED','RECURRED','RESOLVED')),
ADD COLUMN last_alert_at timestamptz,
ADD CONSTRAINT automation_incidents_ack CHECK((acknowledged_at IS NULL)=(acknowledged_by IS NULL));
CREATE INDEX automation_incident_notify ON automation_incidents(last_seen_at,id) WHERE notify IS NOT NULL;
CREATE INDEX automation_incident_filter ON automation_incidents(status,severity,last_seen_at DESC,id);
CREATE INDEX automation_job_latest ON automation_jobs(definition_code,status,finished_at DESC);
CREATE INDEX automation_job_finished ON automation_jobs(finished_at) WHERE finished_at IS NOT NULL;
CREATE TABLE incident_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
incident_id uuid NOT NULL REFERENCES automation_incidents,
action text NOT NULL CHECK(action IN ('OPENED','REOPENED','SEVERITY_RAISED','ACKNOWLEDGED','RESOLVED')),
severity text NOT NULL,actor_id uuid REFERENCES admins,note text CHECK(length(note) BETWEEN 3 AND 160),
created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX incident_event_history ON incident_events(incident_id,created_at,id);
CREATE TABLE automation_processes(name text PRIMARY KEY CHECK(name ~ '^[a-z0-9-]{1,64}$'),
kind text NOT NULL CHECK(kind IN ('worker','scheduler')),
started_at timestamptz NOT NULL DEFAULT clock_timestamp(),heartbeat_at timestamptz NOT NULL DEFAULT clock_timestamp(),
stopped_at timestamptz);
CREATE TABLE recovery_requests(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
idempotency_key uuid NOT NULL UNIQUE,
target_type text NOT NULL CHECK(target_type IN ('JOB','NOTIFICATION','ALERT','PROVIDER_EVENT')),
target_id uuid NOT NULL,actor_id uuid NOT NULL REFERENCES admins,
reason text NOT NULL CHECK(length(reason) BETWEEN 3 AND 160),
status text NOT NULL CHECK(status IN ('COMPLETED','REJECTED')),
result_code text NOT NULL CHECK(result_code ~ '^[A-Z_]{1,40}$'),
result_ref uuid,correlation_id uuid NOT NULL,previous_status text NOT NULL,
confirmed_not_delivered boolean NOT NULL DEFAULT false,alerted boolean NOT NULL DEFAULT false,
created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX recovery_recent ON recovery_requests(created_at DESC,id);
CREATE INDEX recovery_target ON recovery_requests(target_type,target_id);
CREATE INDEX recovery_unalerted ON recovery_requests(created_at) WHERE NOT alerted;
CREATE TABLE alert_deliveries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
incident_id uuid REFERENCES automation_incidents,recovery_id uuid REFERENCES recovery_requests,
channel text NOT NULL DEFAULT 'TELEGRAM' CHECK(channel='TELEGRAM'),
chat_id text NOT NULL CHECK(chat_id ~ '^-?[0-9]{1,20}$'),
event text NOT NULL,severity text NOT NULL,body text NOT NULL CHECK(length(body) BETWEEN 1 AND 500),
dedup_key text NOT NULL UNIQUE,
status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','SENDING','TEMPORARY','PERMANENT','UNCERTAIN','SENT','EXPIRED')),
attempts int NOT NULL DEFAULT 0 CHECK(attempts>=0),max_attempts int NOT NULL DEFAULT 5,
next_attempt_at timestamptz DEFAULT clock_timestamp(),lease_until timestamptz,sent_at timestamptz,
external_id text CHECK(length(external_id)<=40),error_code text CHECK(error_code ~ '^[A-Z_]{1,40}$'),
version int NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
CHECK((status='SENDING')=(lease_until IS NOT NULL)),CHECK((status='SENT')=(sent_at IS NOT NULL)));
CREATE INDEX alert_due ON alert_deliveries(next_attempt_at,id) WHERE status IN ('PENDING','TEMPORARY');
CREATE INDEX alert_recent ON alert_deliveries(created_at DESC,id);
CREATE TABLE alert_attempts(delivery_id uuid NOT NULL REFERENCES alert_deliveries,ordinal int NOT NULL,
chat_id text NOT NULL,started_at timestamptz NOT NULL DEFAULT clock_timestamp(),finished_at timestamptz,
outcome text CHECK(outcome IN ('SENT','TEMPORARY','PERMANENT','UNCERTAIN')),error_code text,
PRIMARY KEY(delivery_id,ordinal),CHECK((finished_at IS NULL)=(outcome IS NULL)));
CREATE INDEX alert_attempt_recent ON alert_attempts(started_at DESC);
INSERT INTO permissions VALUES ('operations.recover');
INSERT INTO role_permissions VALUES ('owner','operations.recover');
`,
      { transaction },
    );
  });
}
export async function down({ context }: Migration) {
  await context.sequelize.transaction(async (transaction) => {
    await context.sequelize.query(
      `
LOCK TABLE automation_incidents,incident_events,recovery_requests,alert_deliveries,alert_attempts IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN IF EXISTS(SELECT FROM incident_events) OR EXISTS(SELECT FROM recovery_requests) OR EXISTS(SELECT FROM alert_deliveries)
OR EXISTS(SELECT FROM automation_incidents WHERE kind IN (${newKinds}) OR severity='CRITICAL')
OR EXISTS(SELECT FROM audit_logs WHERE resource_type='recovery_request')
THEN RAISE EXCEPTION 'Operations history protected'; END IF; END $$;
DELETE FROM role_permissions WHERE permission='operations.recover';
DELETE FROM permissions WHERE code='operations.recover';
DROP TABLE alert_attempts,alert_deliveries,recovery_requests,automation_processes,incident_events;
DROP INDEX automation_job_latest,automation_job_finished,automation_incident_notify,automation_incident_filter;
ALTER TABLE automation_incidents DROP CONSTRAINT automation_incidents_kind_check,DROP CONSTRAINT automation_incidents_severity_check,
DROP CONSTRAINT automation_incidents_ack,DROP COLUMN fingerprint,DROP COLUMN automation_code,DROP COLUMN provider,
DROP COLUMN correlation_id,DROP COLUMN acknowledged_at,DROP COLUMN acknowledged_by,DROP COLUMN resolution_note,
DROP COLUMN notify,DROP COLUMN last_alert_at;
UPDATE automation_incidents SET severity=CASE severity WHEN 'INFO' THEN 'LOW' WHEN 'WARNING' THEN 'MEDIUM' ELSE 'HIGH' END;
ALTER TABLE automation_incidents ADD CONSTRAINT automation_incidents_kind_check CHECK(kind IN (${oldKinds})),
ADD CONSTRAINT automation_incidents_severity_check CHECK(severity IN ('LOW','MEDIUM','HIGH'));
`,
      { transaction },
    );
  });
}
