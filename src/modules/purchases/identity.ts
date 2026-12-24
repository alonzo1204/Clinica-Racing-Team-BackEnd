import { randomUUID } from "node:crypto";
import { UniqueConstraintError } from "sequelize";
import type { z } from "zod";
import type { Config } from "../../config/env.js";
import { UnauthorizedError } from "../../shared/errors/http.js";
import { AuditService } from "../audit/audit.service.js";
import type { Store } from "../identity/store.js";
import {
  digest,
  opaque,
  passwordHash,
  matches,
  Tokens,
} from "../identity/secrets.js";
import { throttle } from "../identity/throttle.js";
import { Verification } from "../verification/engine.js";
import type { Context, Providers } from "../verification/provider.js";
import type {
  Profile,
  activation,
  register,
  recovery,
  contact,
} from "./schema.js";
export type Principal = {
  kind: "customer" | "guest";
  id: string;
  session: string;
};
export type Customer = Profile & {
  id: string;
  version: number;
  emailVerifiedAt: Date | null;
  phoneVerifiedAt: Date | null;
};
export const customerFields =
  'id,first_name AS "firstName",last_name AS "lastName",country,email,phone,document_type AS "documentType",document_number AS "documentNumber",email_verified_at AS "emailVerifiedAt",phone_verified_at AS "phoneVerifiedAt",version';
export function trace(requestId: string, guest = false) {
  return {
    process: guest
      ? ("checkout.guest" as const)
      : ("checkout.customer" as const),
    requestId,
  };
}
export async function createCustomer(
  tx: Store,
  p: Profile,
  requestId: string,
  registered = false,
) {
  const row = await tx.one<{ id: string }>(
    `INSERT INTO customers(first_name,last_name,country,email,phone,document_type,document_number,email_verified_at)
 VALUES($1,$2,$3,$4,$5,$6,$7,CASE WHEN $8 THEN clock_timestamp() END) RETURNING id`,
    p.firstName,
    p.lastName,
    p.country,
    p.email,
    p.phone ?? null,
    p.documentType ?? null,
    p.documentNumber ?? null,
    registered,
  );
  await AuditService.record(tx, trace(requestId, !registered), {
    id: row!.id,
    resource: "customer",
    action: "customer.created",
    after: { version: 1 },
  });
  return row!.id;
}
export async function current(tx: Store, a: Principal, lock = false) {
  if (a.kind !== "customer") throw new UnauthorizedError();
  const user = await tx.one<Customer>(
    "SELECT " +
      customerFields +
      " FROM customers WHERE id=$1" +
      (lock ? " FOR UPDATE" : ""),
    a.id,
  );
  if (
    !user ||
    !(await tx.one(
      "SELECT id FROM customer_auth_sessions WHERE customer_id=$1 AND id=$2 AND revoked_at IS NULL AND rotated_at IS NULL AND idle_until>clock_timestamp()",
      a.id,
      a.session,
    ))
  )
    throw new UnauthorizedError();
  return user;
}
export async function guest(tx: Store, a: Principal, lock = false) {
  const grant = await tx.one<{ event_id: string }>(
    "SELECT event_id FROM guest_sessions WHERE id=$1 AND revoked_at IS NULL AND expires_at>clock_timestamp()" +
      (lock ? " FOR UPDATE" : ""),
    a.id,
  );
  if (!grant || a.kind !== "guest") throw new UnauthorizedError();
  return grant;
}
async function revoke(tx: Store, id: string, family?: string) {
  await tx.rows(
    "UPDATE customer_auth_sessions SET revoked_at=clock_timestamp() WHERE customer_id=$1 AND revoked_at IS NULL AND ($2::uuid IS NULL OR family_id=$2) RETURNING id",
    id,
    family ?? null,
  );
}
async function reset(tx: Store, id: string, hash: string) {
  await tx.rows(
    "UPDATE customer_accounts SET password_hash=$2,version=version+1,updated_at=clock_timestamp() WHERE customer_id=$1 RETURNING id",
    id,
    hash,
  );
  await invalidate(tx, id);
  await tx.event("customer.password.changed", undefined, id);
}
async function invalidate(tx: Store, id: string) {
  await revoke(tx, id);
  await tx.rows(
    "UPDATE verification_challenges SET status='revoked' WHERE subject=$1 AND status='pending' RETURNING id",
    "customer:" + id,
  );
}
type Mail = z.infer<typeof register>;
function activationContext(v: Mail, ip: string): Context {
  return {
    subject: "customer:signup:" + digest(v.email),
    purpose: "ACCOUNT_ACTIVATION",
    destination: v.email,
    channel: v.channel,
    ip,
  };
}
function recoveryContext(v: Mail, id: string, ip: string): Context {
  return {
    subject: "customer:" + id,
    purpose: "PASSWORD_RESET",
    destination: v.email,
    channel: v.channel,
    ip,
  };
}
export class CustomerIdentity {
  readonly tokens: Tokens;
  readonly verification: Verification;
  private dummy?: Promise<string>;
  constructor(
    readonly store: Store,
    c: Config,
    providers?: Providers,
  ) {
    this.tokens = new Tokens(Buffer.from(c.JWT_SECRET, "hex"), "crt-customer");
    this.verification = new Verification(store, c, providers);
  }
  async principal(header?: string): Promise<Principal> {
    const parts = header?.split(" ");
    if (!parts || parts.length !== 2 || !parts[1])
      throw new UnauthorizedError();
    if (parts[0] === "Bearer") {
      const { admin: id, session } = await this.tokens.read(parts[1]);
      const actor = { kind: "customer", id, session } as const;
      await current(this.store, actor);
      return actor;
    }
    if (parts[0] === "Guest") {
      const row = await this.store.one<{ id: string }>(
        "SELECT id FROM guest_sessions WHERE token_digest=$1 AND revoked_at IS NULL AND expires_at>clock_timestamp()",
        digest(parts[1]),
      );
      if (row) return { kind: "guest", id: row.id, session: row.id };
    }
    throw new UnauthorizedError();
  }
  async request(v: Mail, ip: string, forgot: boolean) {
    const row = await this.store.one<{ customer_id: string }>(
      "SELECT customer_id FROM customer_accounts WHERE email=$1",
      v.email,
    );
    if (forgot && row)
      await this.verification.request(recoveryContext(v, row.customer_id, ip));
    if (!forgot && !row)
      await this.verification.request(activationContext(v, ip));
  }
  async activate(v: z.infer<typeof activation>, ip: string, requestId: string) {
    const hash = await passwordHash(v.password);
    try {
      return await this.store.atomic(async (tx) => {
        if (
          !(await this.verification.consume(
            tx,
            activationContext(
              { channel: v.channel, email: v.profile.email },
              ip,
            ),
            v.proof,
          ))
        )
          return false;
        const id = await createCustomer(tx, v.profile, requestId, true);
        await tx.rows(
          "INSERT INTO customer_accounts(customer_id,email,password_hash) VALUES($1,$2,$3) RETURNING id",
          id,
          v.profile.email,
          hash,
        );
        return true;
      });
    } catch (e) {
      if (e instanceof UniqueConstraintError) return false;
      throw e;
    }
  }
  async recover(v: z.infer<typeof recovery>, ip: string) {
    const hash = await passwordHash(v.password);
    return this.store.atomic(async (tx) => {
      const user = await tx.one<{ id: string }>(
        "SELECT c.id FROM customers c JOIN customer_accounts a ON c.id=a.customer_id WHERE a.email=$1 AND c.email_verified_at IS NOT NULL FOR UPDATE OF c",
        v.email,
      );
      if (
        !user ||
        !(await this.verification.consume(
          tx,
          recoveryContext(v, user.id, ip),
          v.proof,
        ))
      )
        return false;
      await reset(tx, user.id, hash);
      return true;
    });
  }
  private async issue(
    tx: Store,
    id: string,
    family: string = randomUUID(),
    expiry?: Date,
  ) {
    const raw = opaque();
    const row = await tx.one<{ id: string; expires: Date }>(
      `INSERT INTO customer_auth_sessions(customer_id,family_id,refresh_digest,expires_at,idle_until)
 VALUES($1,$2,$3,coalesce($4::timestamptz,clock_timestamp()+interval '7 days'),least(clock_timestamp()+interval '12 hours',$4::timestamptz)) RETURNING id,expires_at AS expires`,
      id,
      family,
      digest(raw),
      expiry ?? null,
    );
    await tx.event(
      expiry ? "customer.rotated" : "customer.login",
      undefined,
      id,
    );
    return {
      raw,
      expires: row!.expires,
      accessToken: await this.tokens.sign(id, row!.id),
    };
  }
  async login(email: string, value: string, ip = "unknown") {
    const succeeded = await throttle(this.store, "customer", email, ip);
    const dummy = await (this.dummy ??= passwordHash(opaque()));
    const account = await this.store.one<{
      customer_id: string;
      password_hash: string;
    }>(
      "SELECT customer_id,password_hash FROM customer_accounts WHERE email=$1",
      email,
    );
    if (!(await matches(account?.password_hash ?? dummy, value)) || !account)
      throw new UnauthorizedError();
    return this.store
      .atomic(async (tx) => {
        await tx.rows(
          "SELECT id FROM customers WHERE id=$1 FOR UPDATE",
          account.customer_id,
        );
        if (
          !(await tx.one(
            "SELECT id FROM customer_accounts WHERE customer_id=$1 AND password_hash=$2 AND email=$3",
            account.customer_id,
            account.password_hash,
            email,
          ))
        )
          throw new UnauthorizedError();
        return this.issue(tx, account.customer_id);
      })
      .then(async (session) => {
        await succeeded();
        return session;
      });
  }
  async refresh(raw: string) {
    const key = digest(raw);
    const result = await this.store.atomic(async (tx) => {
      const owner = await tx.one<{ id: string }>(
        "SELECT c.id FROM customers c JOIN customer_auth_sessions s ON s.customer_id=c.id WHERE s.refresh_digest=$1 FOR UPDATE OF c",
        key,
      );
      if (!owner) return;
      const row = await tx.one<{
        id: string;
        family_id: string;
        expires_at: Date;
        rotated_at: Date | null;
        valid: boolean;
      }>(
        "SELECT *,revoked_at IS NULL AND idle_until>clock_timestamp() AS valid FROM customer_auth_sessions WHERE refresh_digest=$1 FOR UPDATE",
        key,
      );
      if (!row) return;
      if (row.rotated_at) {
        await revoke(tx, owner.id, row.family_id);
        await tx.event("customer.replay", undefined, owner.id);
        return;
      }
      if (!row.valid) return;
      await tx.rows(
        "UPDATE customer_auth_sessions SET rotated_at=clock_timestamp() WHERE id=$1 RETURNING id",
        row.id,
      );
      return this.issue(tx, owner.id, row.family_id, row.expires_at);
    });
    if (!result) throw new UnauthorizedError();
    return result;
  }
  async logout(a: Principal, all: boolean) {
    await this.store.atomic(async (tx) => {
      await current(tx, a, true);
      const s = await tx.one<{ family_id: string }>(
        "SELECT family_id FROM customer_auth_sessions WHERE id=$1",
        a.session,
      );
      await revoke(tx, a.id, all ? undefined : s!.family_id);
      await tx.event("customer.logout", undefined, a.id);
    });
  }
  private async password(a: Principal, value: string) {
    const row = await this.store.one<{ password_hash: string }>(
      "SELECT password_hash FROM customer_accounts WHERE customer_id=$1",
      a.id,
    );
    if (!row || !(await matches(row.password_hash, value)))
      throw new UnauthorizedError();
  }
  async changePassword(a: Principal, old: string, next: string) {
    await this.password(a, old);
    const hash = await passwordHash(next);
    await this.store.atomic(async (tx) => {
      await current(tx, a, true);
      await reset(tx, a.id, hash);
    });
  }
  async contact(
    a: Principal,
    v: z.infer<typeof contact> & { proof?: string },
    ip: string,
    requestId: string,
  ) {
    if (v.currentPassword) await this.password(a, v.currentPassword);
    const context = (user: Customer): Context => {
      const destination =
        v.channel === "SMS_OTP"
          ? (v.newPhone ?? user.phone)
          : (v.newEmail ?? user.email);
      if (!destination) throw new UnauthorizedError();
      return {
        destination,
        subject: "customer:" + a.id,
        ip,
        purpose: v.purpose,
        channel: v.channel,
      };
    };
    if (!v.proof)
      return this.verification.request(context(await current(this.store, a)));
    try {
      return await this.store.atomic(async (tx) => {
        const user = await current(tx, a, true);
        if (!(await this.verification.consume(tx, context(user), v.proof!)))
          return false;
        if (v.newEmail)
          await tx.rows(
            "UPDATE customer_accounts SET email=$2,updated_at=clock_timestamp(),version=version+1 WHERE customer_id=$1 RETURNING id",
            a.id,
            v.newEmail,
          );
        const column = v.channel === "SMS_OTP" ? "phone" : "email";
        const row = await tx.one(
          `UPDATE customers SET ${column}=$2,${column}_verified_at=clock_timestamp(),version=version+1,updated_at=clock_timestamp() WHERE id=$1 RETURNING version`,
          a.id,
          context(user).destination,
        );
        if (v.newEmail || v.newPhone) await invalidate(tx, a.id);
        await AuditService.record(tx, trace(requestId), {
          resource: "customer",
          id: a.id,
          action: "customer.updated",
          after: row,
        });
        return true;
      });
    } catch (e) {
      if (e instanceof UniqueConstraintError) return false;
      throw e;
    }
  }
}
