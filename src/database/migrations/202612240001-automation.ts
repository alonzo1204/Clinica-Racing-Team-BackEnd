import type { QueryInterface } from "sequelize";
type Migration = { context: QueryInterface };
export async function up({ context }: Migration) {
  await context.sequelize.transaction(async (transaction) => {
    await context.sequelize.query(
      `
CREATE TABLE automation_definitions(code text PRIMARY KEY CHECK(code ~ '^[a-z][a-z0-9]*(\\.[a-z][a-z0-9]*)+$'),
description text NOT NULL CHECK(length(description) BETWEEN 3 AND 160),
enabled boolean NOT NULL DEFAULT false,sensitive boolean NOT NULL DEFAULT false,manual_only boolean NOT NULL DEFAULT false,
paused_at timestamptz,paused_by uuid REFERENCES admins,
frequency_seconds int NOT NULL CHECK(frequency_seconds BETWEEN 60 AND 86400),
batch_size int NOT NULL CHECK(batch_size BETWEEN 1 AND 50),
concurrency int NOT NULL CHECK(concurrency BETWEEN 1 AND 4),
max_attempts int NOT NULL CHECK(max_attempts BETWEEN 1 AND 10),
timeout_seconds int NOT NULL CHECK(timeout_seconds BETWEEN 10 AND 900),
priority int NOT NULL CHECK(priority BETWEEN 1 AND 9),
next_run_at timestamptz NOT NULL DEFAULT clock_timestamp(),
version int NOT NULL DEFAULT 1 CHECK(version>0),
created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
CHECK((paused_at IS NULL)=(paused_by IS NULL)));
CREATE TABLE automation_jobs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
definition_code text NOT NULL REFERENCES automation_definitions,
dedup_key text NOT NULL UNIQUE CHECK(length(dedup_key) BETWEEN 3 AND 160),
origin text NOT NULL CHECK(origin IN ('SCHEDULER','MANUAL','RETRY')),
status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','RUNNING','RETRY','COMPLETED','FAILED','CANCELLED','UNCERTAIN')),
priority int NOT NULL CHECK(priority BETWEEN 1 AND 9),
payload jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(payload)='object' AND length(payload::text)<=2000),
attempts int NOT NULL DEFAULT 0 CHECK(attempts>=0),
max_attempts int NOT NULL CHECK(max_attempts BETWEEN 1 AND 10),
timeout_seconds int NOT NULL CHECK(timeout_seconds BETWEEN 10 AND 900),
batch_size int NOT NULL CHECK(batch_size BETWEEN 1 AND 50),
run_after timestamptz NOT NULL DEFAULT clock_timestamp(),scheduled_for timestamptz,
requested_by uuid REFERENCES admins,retry_of uuid REFERENCES automation_jobs,
lease_token uuid,lease_until timestamptz,deadline_at timestamptz,heartbeat_at timestamptz,
cancel_requested_at timestamptz,cancel_requested_by uuid REFERENCES admins,
version int NOT NULL DEFAULT 1 CHECK(version>0),
last_outcome text CHECK(last_outcome IS NULL OR last_outcome IN ('COMPLETED','RETRY','FAILED','CANCELLED','UNCERTAIN','TIMEOUT','ABANDONED')),
last_error text CHECK(last_error IS NULL OR last_error ~ '^[A-Z_]{1,40}$'),
created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),finished_at timestamptz,
CHECK(attempts<=max_attempts),
CHECK((status='RUNNING')=(lease_token IS NOT NULL)),
CHECK((status='RUNNING')=(lease_until IS NOT NULL)),
CHECK((status='RUNNING')=(deadline_at IS NOT NULL)),
CHECK((status IN ('COMPLETED','FAILED','CANCELLED','UNCERTAIN'))=(finished_at IS NOT NULL)),
CHECK((origin='MANUAL')<=(requested_by IS NOT NULL)),CHECK((origin='RETRY')=(retry_of IS NOT NULL)),
CHECK((cancel_requested_at IS NULL)=(cancel_requested_by IS NULL)),
CHECK((origin='SCHEDULER')=(scheduled_for IS NOT NULL)));
CREATE UNIQUE INDEX automation_active_scheduler ON automation_jobs(definition_code) WHERE origin='SCHEDULER' AND status IN ('PENDING','RETRY','RUNNING');
CREATE UNIQUE INDEX automation_active_request ON automation_jobs(definition_code) WHERE origin<>'SCHEDULER' AND status IN ('PENDING','RETRY','RUNNING');
CREATE INDEX automation_ready ON automation_jobs(definition_code,priority,run_after,id) WHERE status IN ('PENDING','RETRY');
CREATE INDEX automation_running ON automation_jobs(lease_until) WHERE status='RUNNING';
CREATE INDEX automation_history ON automation_jobs(definition_code,created_at DESC,id);
CREATE INDEX automation_open ON automation_jobs(created_at DESC,id) WHERE status IN ('FAILED','UNCERTAIN');
CREATE TABLE automation_runs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
job_id uuid NOT NULL REFERENCES automation_jobs,ordinal int NOT NULL CHECK(ordinal>0),
lease_token uuid NOT NULL,
worker text NOT NULL CHECK(worker ~ '^[a-z0-9-]{1,64}$'),
started_at timestamptz NOT NULL DEFAULT clock_timestamp(),finished_at timestamptz,
outcome text CHECK(outcome IS NULL OR outcome IN ('COMPLETED','RETRY','FAILED','CANCELLED','UNCERTAIN','TIMEOUT','ABANDONED')),
effects jsonb CHECK(effects IS NULL OR (jsonb_typeof(effects)='object' AND length(effects::text)<=1000)),
UNIQUE(job_id,ordinal),CHECK((finished_at IS NULL)=(outcome IS NULL)));
CREATE INDEX automation_run_recent ON automation_runs(started_at DESC,id);
CREATE TABLE automation_commands(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
definition_code text NOT NULL REFERENCES automation_definitions,job_id uuid REFERENCES automation_jobs,
actor_id uuid NOT NULL REFERENCES admins,
command text NOT NULL CHECK(command IN ('configure','pause','resume','run','retry','cancel')),
reason text NOT NULL CHECK(length(reason) BETWEEN 3 AND 160),
created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX automation_command_recent ON automation_commands(definition_code,created_at DESC,id);
CREATE TABLE automation_incidents(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
kind text NOT NULL CHECK(kind IN ('PURCHASE_WITHOUT_PARTICIPATION','CAPACITY_MISMATCH','LEGACY_PENDING','DOMAIN_EVENT_STALLED','JOB_ABANDONED','NOTIFICATION_UNCERTAIN','MEDIA_UNAVAILABLE','AUTOMATION_DELAYED','FINANCIAL_CASE_OPEN')),
reference text NOT NULL CHECK(length(reference) BETWEEN 1 AND 120),
severity text NOT NULL CHECK(severity IN ('LOW','MEDIUM','HIGH')),
status text NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','ACKNOWLEDGED','RESOLVED')),
detail jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(detail)='object' AND length(detail::text)<=2000),
occurrences int NOT NULL DEFAULT 1 CHECK(occurrences>0),
first_seen_at timestamptz NOT NULL DEFAULT clock_timestamp(),last_seen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
resolved_at timestamptz,resolved_by uuid REFERENCES admins,version int NOT NULL DEFAULT 1 CHECK(version>0),
UNIQUE(kind,reference),CHECK((status='RESOLVED')=(resolved_at IS NOT NULL)),CHECK((resolved_at IS NULL)=(resolved_by IS NULL)),
CHECK(last_seen_at>=first_seen_at));
CREATE INDEX automation_incident_open ON automation_incidents(last_seen_at DESC,id) WHERE status<>'RESOLVED';
INSERT INTO permissions VALUES ('automation.read'),('automation.manage');
INSERT INTO role_permissions VALUES ('owner','automation.read'),('owner','automation.manage'),('auditor','automation.read');
INSERT INTO automation_definitions(code,description,enabled,sensitive,manual_only,frequency_seconds,batch_size,concurrency,max_attempts,timeout_seconds,priority) VALUES
('delivery.events','Procesa eventos PURCHASE_CONFIRMED pendientes',true,false,false,120,20,1,5,60,1),
('raffle.close','Cierra ventas de sorteos vencidos',true,false,false,300,20,1,3,60,2),
('purchase.expire','Libera reservas vencidas sin evidencia',true,false,false,300,20,1,3,60,2),
('raffle.open','Abre sorteos programados con horario cumplido',true,false,false,300,20,1,3,60,3),
('ticket.refill','Repone bloques INCREMENTAL_POOL bajo umbral',true,false,false,600,10,1,3,120,4),
('delivery.recover','Recupera envíos interrumpidos como inciertos',true,false,false,600,20,1,3,60,4),
('delivery.dispatch','Entrega notificaciones pendientes',false,true,false,300,20,1,3,120,5),
('ticket.legacy','Emite segmentos LEGACY autorizados',false,true,true,3600,1,1,1,300,6),
('integrity.audit','Detecta inconsistencias financieras y de tickets',true,false,false,3600,50,1,2,300,7),
('media.integrity','Verifica integridad de archivos de medios',false,false,false,86400,25,1,2,300,8);
`,
      { transaction },
    );
  });
}
export async function down({ context }: Migration) {
  await context.sequelize.transaction(async (transaction) => {
    await context.sequelize.query(
      `
LOCK TABLE automation_runs,automation_incidents,automation_commands,automation_jobs IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN IF EXISTS(SELECT FROM automation_runs) OR EXISTS(SELECT FROM automation_incidents) OR EXISTS(SELECT FROM automation_commands) OR EXISTS(SELECT FROM automation_jobs WHERE status<>'PENDING') THEN RAISE EXCEPTION 'Protected automation history'; END IF; END $$;
DELETE FROM role_permissions WHERE permission IN ('automation.read','automation.manage');
DELETE FROM permissions WHERE code IN ('automation.read','automation.manage');
DROP TABLE automation_runs,automation_commands,automation_jobs,automation_incidents,automation_definitions;
`,
      { transaction },
    );
  });
}
