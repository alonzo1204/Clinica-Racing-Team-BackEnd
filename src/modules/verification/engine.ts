import {
  createHmac,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import {
  type Context,
  type Providers,
  checkProviders,
  normalize,
} from "./provider.js";
import { Store } from "../identity/store.js";
import { digest, opaque } from "../identity/secrets.js";
import type { Config } from "../../config/env.js";
type Challenge = {
  id: string;
  digest: string | null;
  provider_ref: string | null;
  valid: boolean;
  delivery: string;
};
const windowSql = "clock_timestamp()-interval '15 minutes'";
export class Verification {
  constructor(
    private store: Store,
    private config: Config,
    private providers: Providers = {},
  ) {
    checkProviders(config.NODE_ENV, providers);
  }
  private mac(...values: string[]) {
    return createHmac("sha256", this.config.OTP_SECRET)
      .update(JSON.stringify(values))
      .digest("hex");
  }
  private keys(c: Context) {
    const destination = normalize(c.channel, c.destination);
    return {
      destination,
      to: this.mac("to", destination),
      ip: this.mac("ip", c.ip),
    };
  }
  private proof(c: Context, id: string, to: string, value: string) {
    return c.channel === "EMAIL_LINK"
      ? digest(value)
      : this.mac(id, c.subject, c.channel, c.purpose, to, value);
  }
  private async lock(tx: Store, c: Context, to: string, ip: string) {
    const scopes = ["identity:" + c.subject, "recipient:" + to, "ip:" + ip];
    if (c.channel === "SMS_OTP") scopes.push("sms-quota");
    for (const scope of scopes.sort())
      await tx.rows(
        "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
        scope,
      );
  }
  private async attempts(tx: Store, c: Context, to: string, ip: string) {
    const hit = await tx.one(
      `SELECT 1 FROM verification_challenges WHERE (subject=$1 OR recipient_key=$2) AND last_attempt_at>${windowSql} HAVING sum(attempts)>=5 OR (SELECT count(*) FROM security_events WHERE ip_key=$3 AND created_at>${windowSql})>=20`,
      c.subject,
      to,
      ip,
    );
    return !!hit;
  }
  async request(c: Context, template?: { version: number; body: string }) {
    const { destination, to, ip } = this.keys(c);
    const p = this.providers[c.channel];
    if (!p || p.accepts?.(destination) === false) return false;
    const id = randomUUID();
    const secret =
      p.mode === "managed"
        ? ""
        : c.channel === "EMAIL_LINK"
          ? opaque()
          : String(randomInt(1000000)).padStart(6, "0");
    const reserved = await this.store.atomic(async (tx) => {
      await this.lock(tx, c, to, ip);
      if (await this.attempts(tx, c, to, ip)) return false;
      const blocked = await tx.one(
        `SELECT 1 FROM verification_challenges WHERE created_at>${windowSql}
 HAVING count(*) FILTER(WHERE subject=$1 OR recipient_key=$2)>=4 OR count(*) FILTER(WHERE ip_key=$3)>=10
 OR max(created_at) FILTER(WHERE subject=$1 OR recipient_key=$2)>clock_timestamp()-interval '60 seconds'`,
        c.subject,
        to,
        ip,
      );
      if (blocked) return false;
      if (
        c.channel === "SMS_OTP" &&
        (await tx.one(
          "SELECT 1 FROM verification_challenges WHERE channel='SMS_OTP' AND created_at>clock_timestamp()-interval '24 hours' HAVING count(*) >= $1",
          this.config.SMS_DAILY_LIMIT,
        ))
      )
        return false;
      await this.revoke(tx, c.subject, c.purpose);
      await tx.rows(
        `INSERT INTO verification_challenges(id,subject,purpose,channel,recipient_key,ip_key,digest,status,delivery,expires_at)
 VALUES($1,$2,$3,$4,$5,$6,$7,'pending','queued',clock_timestamp()+interval '5 minutes') RETURNING id`,
        id,
        c.subject,
        c.purpose,
        c.channel,
        to,
        ip,
        p.mode === "local" ? this.proof(c, id, to, secret) : null,
      );
      await tx.event("verification.requested", undefined, id);
      return true;
    });
    if (!reserved) return false;
    const input = {
      ...(template ? { template } : {}),
      destination,
      channel: c.channel,
      purpose: c.purpose,
      challengeId: id,
      signal: AbortSignal.timeout(4000),
    };
    let delivery = "failed",
      ref: string | null = null,
      message: string | null = null;
    try {
      if (p.mode === "local") {
        const sent = await p.send({ ...input, secret });
        if (typeof sent === "string") delivery = sent;
        else {
          delivery = sent.delivery;
          message = sent.reference ?? null;
        }
      } else {
        const result = await p.start(input);
        if (result.reference) {
          delivery = result.delivery;
          ref = result.reference;
        }
      }
    } catch {
      delivery = "failed";
    }
    return this.store.atomic(async (tx) => {
      const saved = await tx.one(
        `UPDATE verification_challenges SET delivery=$2,provider_ref=$3,message_id=$4,status=CASE WHEN $2='failed' THEN 'failed' ELSE status END WHERE id=$1 AND status='pending' RETURNING id`,
        id,
        delivery,
        ref,
        message,
      );
      await tx.event("delivery." + delivery, undefined, id);
      return !!saved && delivery !== "failed";
    });
  }
  async revoke(tx: Store, subject: string, purpose: string) {
    await tx.rows(
      "UPDATE verification_challenges SET status='revoked' WHERE subject=$1 AND purpose=$2 AND status='pending' RETURNING id",
      subject,
      purpose,
    );
  }
  async consume(tx: Store, c: Context, value: string) {
    if (!tx.transaction) throw Error("Transaction required");
    const { to, ip } = this.keys(c);
    const p = this.providers[c.channel];
    if (!p) return false;
    await this.lock(tx, c, to, ip);
    const row = await tx.one<Challenge>(
      `SELECT *,expires_at>clock_timestamp() AS valid FROM verification_challenges WHERE subject=$1 AND purpose=$2 AND channel=$3 AND recipient_key=$4 AND status='pending' FOR UPDATE`,
      c.subject,
      c.purpose,
      c.channel,
      to,
    );
    if (!row || row.delivery === "queued") return false;
    if (!row.valid || (await this.attempts(tx, c, to, ip))) {
      await tx.rows(
        "UPDATE verification_challenges SET status=$2 WHERE id=$1 RETURNING id",
        row.id,
        row.valid ? "locked" : "expired",
      );
      await tx.event(
        row.valid ? "verification.locked" : "verification.expired",
        undefined,
        row.id,
      );
      return false;
    }
    let ok = false;
    if (p.mode === "local" && row.digest) {
      const a = Buffer.from(row.digest),
        b = Buffer.from(this.proof(c, row.id, to, value));
      ok = a.length === b.length && timingSafeEqual(a, b);
    } else if (p.mode === "managed" && row.provider_ref) {
      try {
        ok = await p.verify(row.provider_ref, value, AbortSignal.timeout(4000));
      } catch {
        ok = false;
      }
    }
    const changed = await tx.one(
      `UPDATE verification_challenges SET attempts=attempts+1,last_attempt_at=clock_timestamp(),
 status=CASE WHEN $2 THEN 'verified' WHEN attempts>=4 THEN 'locked' ELSE 'pending' END,
 consumed_at=CASE WHEN $2 THEN clock_timestamp() END WHERE id=$1 AND expires_at>clock_timestamp() RETURNING id`,
      row.id,
      ok,
    );
    if (!ok)
      await tx.rows(
        "INSERT INTO security_events(kind,ref,ip_key) VALUES('verification.attempt',$1,$2) RETURNING id",
        row.id,
        ip,
      );
    await tx.event(
      ok && changed ? "verification.consumed" : "verification.denied",
      undefined,
      row.id,
    );
    return !!changed && ok;
  }
}
