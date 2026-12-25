import type { QueryInterface } from "sequelize";
type Migration = { context: QueryInterface };
// Additive: account login throttling and provider message identifiers.
export async function up({ context }: Migration) {
  await context.sequelize.transaction(async (transaction) => {
    await context.sequelize.query(
      `
CREATE TABLE auth_throttle(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
account_key char(64) NOT NULL,ip_key char(64) NOT NULL,
succeeded boolean NOT NULL DEFAULT false,created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX auth_throttle_account ON auth_throttle(account_key,created_at);
ALTER TABLE verification_challenges ADD COLUMN message_id text CHECK(message_id ~ '^[A-Za-z0-9_-]{1,100}$');
`,
      { transaction },
    );
  });
}
export async function down({ context }: Migration) {
  await context.sequelize.transaction(async (transaction) => {
    await context.sequelize.query(
      `
DROP TABLE auth_throttle;
ALTER TABLE verification_challenges DROP COLUMN message_id;
`,
      { transaction },
    );
  });
}
