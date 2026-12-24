import type { QueryInterface } from "sequelize";
type Migration = { context: QueryInterface };
// External transaction identifiers are unique per provider, or per channel for
// manual entries, instead of across every bank and wallet.
export async function up({ context }: Migration) {
  await context.sequelize.transaction(async (transaction) => {
    await context.sequelize.query(
      `
ALTER TABLE payment_movements ADD COLUMN scope text;
UPDATE payment_movements SET scope=coalesce((SELECT e.provider FROM provider_events e WHERE e.movement_id=payment_movements.id ORDER BY e.received_at LIMIT 1),channel);
ALTER TABLE payment_movements ALTER COLUMN scope SET NOT NULL,
ADD CONSTRAINT payment_movements_scope_check CHECK(length(scope) BETWEEN 1 AND 40),
ADD CONSTRAINT payment_movements_scoped_key UNIQUE(source,scope,external_id),
DROP CONSTRAINT payment_movements_source_external_id_key;
-- The unfiltered job history had no index matching its order.
CREATE INDEX automation_job_recent ON automation_jobs(created_at DESC,id);
`,
      { transaction },
    );
  });
}
export async function down({ context }: Migration) {
  await context.sequelize.transaction(async (transaction) => {
    await context.sequelize.query(
      `
LOCK TABLE payment_movements IN ACCESS EXCLUSIVE MODE;
DROP INDEX automation_job_recent;
DO $$ BEGIN IF EXISTS(SELECT FROM payment_movements GROUP BY source,external_id HAVING count(*)>1)
THEN RAISE EXCEPTION 'Financial history protected'; END IF; END $$;
ALTER TABLE payment_movements ADD CONSTRAINT payment_movements_source_external_id_key UNIQUE(source,external_id),
DROP CONSTRAINT payment_movements_scoped_key,
DROP CONSTRAINT payment_movements_scope_check,
DROP COLUMN scope;
`,
      { transaction },
    );
  });
}
