import { randomUUID } from "node:crypto";
import { UnauthorizedError } from "../../shared/errors/http.js";
import { digest, opaque, passwordHash, matches, Tokens } from "./secrets.js";
import { Store } from "./store.js";
import { throttle } from "./throttle.js";
export interface Actor {
  admin: string;
  session: string;
}
export interface Account {
  id: string;
  status: string;
  email: string;
  phone: string | null;
  password_hash: string;
  email_verified_at: Date | null;
  phone_verified_at: Date | null;
}
export async function revoke(tx: Store, admin: string, family?: string) {
  return tx.rows(
    "UPDATE auth_sessions SET revoked_at=now() WHERE admin_id=$1 AND revoked_at IS NULL AND ($2::uuid IS NULL OR family_id=$2) RETURNING id",
    admin,
    family ?? null,
  );
}
export async function current(tx: Store, a: Actor, lock = false) {
  const admin = await tx.one<Account>(
    "SELECT * FROM admins WHERE id=$1 AND status='active'" +
      (lock ? " FOR UPDATE" : ""),
    a.admin,
  );
  const session = await tx.one(
    "SELECT id FROM auth_sessions WHERE id=$1 AND admin_id=$2 AND rotated_at IS NULL AND revoked_at IS NULL AND idle_until>clock_timestamp()",
    a.session,
    a.admin,
  );
  if (!admin || !session) throw new UnauthorizedError();
  return admin;
}
export async function reset(tx: Store, id: string, encoded: string) {
  await tx.rows(
    "UPDATE admins SET password_hash=$2 WHERE id=$1 RETURNING id",
    id,
    encoded,
  );
  await revoke(tx, id);
  await tx.rows(
    "UPDATE verification_challenges SET status='revoked' WHERE subject=$1 AND status='pending' RETURNING id",
    "admin:" + id,
  );
  await tx.event("password.changed", id);
}
export class Sessions {
  private dummy?: Promise<string>;
  constructor(
    readonly store: Store,
    readonly tokens: Tokens,
  ) {}
  private async issue(
    tx: Store,
    id: string,
    family: string = randomUUID(),
    expires?: Date,
  ) {
    const raw = opaque();
    const row = await tx.one<{ id: string; expires_at: Date }>(
      `INSERT INTO auth_sessions(admin_id,family_id,refresh_digest,expires_at,idle_until)
 VALUES($1,$2,$3,coalesce($4::timestamptz,now()+interval '7 days'),least(now()+interval '12 hours',$4::timestamptz)) RETURNING id,expires_at`,
      id,
      family,
      digest(raw),
      expires ?? null,
    );
    if (!row) throw new UnauthorizedError();
    await tx.event(expires ? "auth.rotated" : "auth.login", id, family);
    return {
      raw,
      expires: row.expires_at,
      accessToken: await this.tokens.sign(id, row.id),
    };
  }
  async login(email: string, value: string, ip = "unknown") {
    const succeeded = await throttle(this.store, "admin", email, ip);
    const dummy = await (this.dummy ??= passwordHash(opaque()));
    const account = await this.store.one<Account>(
      "SELECT * FROM admins WHERE email=$1",
      email,
    );
    const ok = await matches(account?.password_hash ?? dummy, value);
    if (!account || !ok || account.status !== "active") {
      await this.store.event("auth.denied", account?.id);
      throw new UnauthorizedError();
    }
    return this.store
      .atomic(async (tx) => {
        const valid = await tx.one(
          "SELECT id FROM admins WHERE id=$1 AND status='active' AND password_hash=$2 FOR UPDATE",
          account.id,
          account.password_hash,
        );
        if (!valid) throw new UnauthorizedError();
        return this.issue(tx, account.id);
      })
      .then(async (session) => {
        await succeeded();
        return session;
      });
  }
  async rotate(raw: string) {
    const hash = digest(raw);
    const result = await this.store.atomic(async (tx) => {
      const admin = await tx.one<{ id: string }>(
        `SELECT a.id FROM admins a JOIN auth_sessions s ON a.id=s.admin_id WHERE s.refresh_digest=$1 AND a.status='active' FOR UPDATE OF a`,
        hash,
      );
      if (!admin) return;
      const s = await tx.one<{
        family_id: string;
        expires_at: Date;
        rotated_at: Date | null;
        revoked_at: Date | null;
        valid: boolean;
      }>(
        "SELECT *,idle_until>clock_timestamp() AS valid FROM auth_sessions WHERE refresh_digest=$1 FOR UPDATE",
        hash,
      );
      if (!s) return;
      if (s.rotated_at) {
        await revoke(tx, admin.id, s.family_id);
        await tx.event("auth.replay", admin.id, s.family_id);
        return;
      }
      if (!s.valid || s.revoked_at) return;
      await tx.rows(
        "UPDATE auth_sessions SET rotated_at=now() WHERE refresh_digest=$1 RETURNING id",
        hash,
      );
      return this.issue(tx, admin.id, s.family_id, s.expires_at);
    });
    if (!result) throw new UnauthorizedError();
    return result;
  }
  async change(a: Actor, old: string, next: string) {
    const account = await current(this.store, a);
    if (!(await matches(account.password_hash, old)))
      throw new UnauthorizedError();
    const encoded = await passwordHash(next);
    await this.store.atomic(async (tx) => {
      await current(tx, a, true);
      await reset(tx, a.admin, encoded);
    });
  }
  async logout(a: Actor, which: "all" | "current" | string) {
    await this.store.atomic(async (tx) => {
      await current(tx, a, true);
      const family =
        which === "current"
          ? (
              await tx.one<{ family_id: string }>(
                "SELECT family_id FROM auth_sessions WHERE id=$1",
                a.session,
              )
            )?.family_id
          : which;
      if (
        !family ||
        !(await revoke(tx, a.admin, family === "all" ? undefined : family))
          .length
      )
        throw new UnauthorizedError();
      await tx.event(
        "auth.logout",
        a.admin,
        family === "all" ? undefined : family,
      );
    });
  }
}
