import type { QueryInterface } from "sequelize";
type Migration = { context: QueryInterface };
const codes =
  "'provider.inbox','provider.recover','evidence.extract','payment.reconcile'";
export async function up({ context }: Migration) {
  await context.sequelize.transaction(async (transaction) => {
    await context.sequelize.query(
      `
CREATE TABLE provider_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
provider text NOT NULL CHECK(provider ~ '^[A-Z]{3,20}$'),external_id text NOT NULL CHECK(length(external_id) BETWEEN 1 AND 80),
transaction_ref text NOT NULL CHECK(length(transaction_ref) BETWEEN 1 AND 80),fingerprint char(64) NOT NULL,
data jsonb NOT NULL CHECK(jsonb_typeof(data)='object' AND length(data::text)<=2000),
status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','PROCESSED','REVIEW','FAILED','UNCERTAIN')),
attempts int NOT NULL DEFAULT 0 CHECK(attempts>=0),error_code text CHECK(error_code IS NULL OR error_code ~ '^[A-Z_]{1,40}$'),
correlation_id uuid NOT NULL,movement_id uuid REFERENCES payment_movements,version int NOT NULL DEFAULT 1,
received_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
UNIQUE(provider,external_id));
CREATE INDEX provider_events_queue ON provider_events(received_at,id) WHERE status='PENDING';
CREATE INDEX provider_events_transaction ON provider_events(provider,transaction_ref);
CREATE INDEX provider_events_movement ON provider_events(movement_id);
CREATE TABLE provider_event_attempts(event_id uuid NOT NULL REFERENCES provider_events,ordinal int NOT NULL CHECK(ordinal>0),
outcome text NOT NULL,error_code text,finished_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(event_id,ordinal));
CREATE TABLE evidence_extractions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),attempt_id uuid NOT NULL REFERENCES payment_attempts,
checksum char(64) NOT NULL,engine text NOT NULL CHECK(length(engine) BETWEEN 1 AND 60),
status text NOT NULL CHECK(status IN ('COMPLETED','UNREADABLE','INCOMPLETE','CONFLICTING','INVALID','UNSUPPORTED','FAILED')),
fields jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(fields)='object' AND length(fields::text)<=4000),
duplicate_evidence boolean NOT NULL DEFAULT false,
phash bit(64),similar_evidence boolean NOT NULL DEFAULT false,attempts int NOT NULL DEFAULT 1,
created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
UNIQUE(attempt_id));
CREATE INDEX evidence_fingerprint ON evidence_extractions(checksum);
CREATE INDEX evidence_status ON evidence_extractions(status,updated_at DESC,id);
CREATE TABLE reconciliation_results(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),movement_id uuid NOT NULL REFERENCES payment_movements,
attempt_id uuid REFERENCES payment_attempts,purchase_id uuid REFERENCES purchases,
outcome text NOT NULL CHECK(outcome IN ('VERIFIED_MATCH','REVIEW_REQUIRED','NO_MATCH','AMBIGUOUS','DUPLICATE','INVALID','PROVIDER_UNAVAILABLE','UNCERTAIN')),
explanation jsonb NOT NULL CHECK(jsonb_typeof(explanation)='object' AND length(explanation::text)<=2000),
created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
UNIQUE NULLS NOT DISTINCT(movement_id,attempt_id));
CREATE INDEX reconciliation_recent ON reconciliation_results(outcome,updated_at DESC,id);
INSERT INTO automation_definitions(code,description,enabled,sensitive,manual_only,frequency_seconds,batch_size,concurrency,max_attempts,timeout_seconds,priority) VALUES
('provider.inbox','Procesa eventos verificados de proveedores',false,false,false,60,20,1,3,60,1),
('provider.recover','Reencola eventos de proveedor con fallos transitorios',false,false,false,900,20,1,3,60,5),
('evidence.extract','Extrae candidatos OCR de comprobantes privados',false,false,false,120,5,1,2,300,5),
('payment.reconcile','Concilia movimientos con intentos de pago',false,false,false,120,20,1,3,120,2);
`,
      { transaction },
    );
  });
}
export async function down({ context }: Migration) {
  await context.sequelize.transaction(async (transaction) => {
    await context.sequelize.query(
      `
LOCK TABLE provider_events,evidence_extractions,reconciliation_results,automation_jobs,automation_commands IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN IF EXISTS(SELECT FROM provider_events) OR EXISTS(SELECT FROM evidence_extractions) OR EXISTS(SELECT FROM reconciliation_results)
OR EXISTS(SELECT FROM automation_jobs WHERE definition_code IN (${codes})) OR EXISTS(SELECT FROM automation_commands WHERE definition_code IN (${codes}))
THEN RAISE EXCEPTION 'Reconciliation history protected'; END IF; END $$;
DELETE FROM automation_definitions WHERE code IN (${codes});
DROP TABLE reconciliation_results,evidence_extractions,provider_event_attempts,provider_events;
`,
      { transaction },
    );
  });
}
