import { ForbiddenError } from "../../shared/errors/http.js";
import type { Channel, Context } from "../verification/provider.js";
import { Verification } from "../verification/engine.js";
import { current, reset, type Actor, type Account } from "./sessions.js";
import { passwordHash } from "./secrets.js";
import { Store } from "./store.js";
function contact(account: Account, channel: Channel, ip: string): Context {
  const sms = channel === "SMS_OTP";
  const destination = sms ? account.phone : account.email;
  if (!destination) throw new ForbiddenError();
  return {
    subject: "admin:" + account.id,
    channel,
    ip,
    destination,
    purpose: sms ? "PHONE_VERIFICATION" : "EMAIL_VERIFICATION",
  };
}
function recovery(account: Account, ip: string): Context {
  return { ...contact(account, "EMAIL_LINK", ip), purpose: "PASSWORD_RESET" };
}
export class IdentityVerification {
  constructor(
    private store: Store,
    private engine: Verification,
  ) {}
  async request(a: Actor, channel: Channel, ip: string) {
    const account = await current(this.store, a);
    return this.engine.request(contact(account, channel, ip));
  }
  async confirm(a: Actor, channel: Channel, ip: string, value: string) {
    return this.store.atomic(async (tx) => {
      const account = await current(tx, a, true);
      if (
        !(await this.engine.consume(tx, contact(account, channel, ip), value))
      )
        return false;
      const column =
        channel === "SMS_OTP" ? "phone_verified_at" : "email_verified_at";
      await tx.rows(
        "UPDATE admins SET " + column + "=now() WHERE id=$1 RETURNING id",
        a.admin,
      );
      await tx.event("contact.verified", a.admin);
      return true;
    });
  }
  async forgot(email: string, ip: string) {
    const user = await this.store.one<Account>(
      "SELECT * FROM admins WHERE email=$1 AND status='active' AND email_verified_at IS NOT NULL",
      email,
    );
    if (user) await this.engine.request(recovery(user, ip));
  }
  async recover(email: string, ip: string, value: string, next: string) {
    const encoded = await passwordHash(next);
    return this.store.atomic(async (tx) => {
      const user = await tx.one<Account>(
        "SELECT * FROM admins WHERE email=$1 AND status='active' AND email_verified_at IS NOT NULL FOR UPDATE",
        email,
      );
      if (!user || !(await this.engine.consume(tx, recovery(user, ip), value)))
        return false;
      await reset(tx, user.id, encoded);
      await tx.event("recovery.completed", user.id);
      return true;
    });
  }
}
