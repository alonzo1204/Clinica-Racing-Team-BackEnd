import type { QueryInterface } from "sequelize";
type Migration = { context: QueryInterface };
export async function up({ context }: Migration) {
  const db = context.sequelize;
  await db.transaction(async (transaction) => {
    await db.query(
      `
 CREATE TABLE admins(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 email text NOT NULL UNIQUE CHECK(email=lower(email)),
 phone text UNIQUE,
 password_hash text NOT NULL,
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','blocked','disabled')),
 email_verified_at timestamptz, phone_verified_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now());
 CREATE TABLE roles(code text PRIMARY KEY);
 CREATE TABLE permissions(code text PRIMARY KEY);
 CREATE TABLE admin_roles(admin_id uuid REFERENCES admins,role text REFERENCES roles,PRIMARY KEY(admin_id,role));
 CREATE TABLE role_permissions(role text REFERENCES roles,permission text REFERENCES permissions,PRIMARY KEY(role,permission));
 INSERT INTO roles VALUES('owner'),('auditor'),('operator');
 INSERT INTO permissions VALUES ('admin.read'),('admin.manage'),('role.read'),('role.manage'),('security.audit.read'),('business.settings.manage'),('catalog.manage'),('motorcycle.manage'),('event.manage'),('payment.review'),('ticket.manage'),('winner.manage');
 INSERT INTO role_permissions SELECT 'owner',code FROM permissions;
 INSERT INTO role_permissions VALUES ('auditor','admin.read'),('auditor','role.read'),('auditor','security.audit.read'),('operator','catalog.manage');
 CREATE TABLE auth_sessions(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),family_id uuid NOT NULL,
 admin_id uuid NOT NULL REFERENCES admins,refresh_digest text UNIQUE NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),expires_at timestamptz NOT NULL,
 idle_until timestamptz NOT NULL,rotated_at timestamptz,revoked_at timestamptz,
 CHECK(idle_until<=expires_at));
 CREATE UNIQUE INDEX current_generation ON auth_sessions(family_id) WHERE rotated_at IS NULL;
 CREATE INDEX sessions_admin ON auth_sessions(admin_id,family_id);
 CREATE TABLE verification_challenges(
 id uuid PRIMARY KEY,subject text NOT NULL,purpose text NOT NULL,
 channel text NOT NULL CHECK(channel IN ('EMAIL_OTP','SMS_OTP','EMAIL_LINK')),
 recipient_key text NOT NULL,ip_key text NOT NULL,
 digest text,provider_ref text,
 status text NOT NULL CHECK(status IN ('pending','verified','revoked','locked','failed','expired')),
 delivery text NOT NULL CHECK(delivery IN ('queued','accepted','delivered','failed')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 last_attempt_at timestamptz,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL,consumed_at timestamptz,
 CHECK(digest IS NULL OR provider_ref IS NULL));
 CREATE UNIQUE INDEX challenge_active ON verification_challenges(subject,purpose) WHERE status='pending';
 CREATE INDEX challenge_subject ON verification_challenges(subject,created_at);
 CREATE INDEX challenge_destination ON verification_challenges(recipient_key,created_at);
 CREATE INDEX challenge_source ON verification_challenges(ip_key,created_at);
 CREATE INDEX challenge_budget ON verification_challenges(channel,created_at);
 CREATE TABLE security_events(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_id uuid REFERENCES admins,kind text NOT NULL,ref uuid,ip_key text,created_at timestamptz NOT NULL DEFAULT clock_timestamp());
 CREATE INDEX security_source ON security_events(ip_key,created_at) WHERE ip_key IS NOT NULL;
 CREATE INDEX security_time ON security_events(created_at DESC,id DESC);
 CREATE INDEX security_actor ON security_events(actor_id,created_at DESC);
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
 LOCK TABLE admins,verification_challenges,security_events,roles,permissions IN ACCESS EXCLUSIVE MODE;
 DO $$ BEGIN
 IF EXISTS(SELECT FROM admins) OR EXISTS(SELECT FROM security_events) OR EXISTS(SELECT FROM verification_challenges)
 OR (SELECT count(*) FROM roles)<>3 OR (SELECT count(*) FROM permissions)<>12 OR (SELECT count(*) FROM role_permissions)<>16
 THEN RAISE EXCEPTION 'Non-empty identity schema'; END IF;
 END $$;
 DROP TABLE security_events,verification_challenges,auth_sessions,role_permissions,admin_roles,permissions,roles,admins;
 `,
      { transaction },
    );
  });
}
