import { TooManyRequestsError } from "../../shared/errors/http.js";
import { digest } from "./secrets.js";
import type { Store } from "./store.js";
// Counted in PostgreSQL, so it holds across instances and restarts, and behaves
// the same whether the account exists. An address that signed in recently is
// exempt from the account-wide ceiling: strangers cannot lock the owner out.
// Proof of control through recovery makes this address trusted again, so an
// attacker's failures cannot keep the owner out.
export async function trust(
  store: Store,
  scope: "admin" | "customer",
  email: string,
  ip: string,
) {
  await store.rows(
    "INSERT INTO auth_throttle(account_key,ip_key,succeeded) VALUES($1,$2,true) RETURNING id",
    digest(scope + ":" + email.toLowerCase()),
    digest("ip:" + ip),
  );
}
export async function throttle(
  store: Store,
  scope: "admin" | "customer",
  email: string,
  ip: string,
) {
  const account = digest(scope + ":" + email.toLowerCase());
  const source = digest("ip:" + ip);
  // The attempt is reserved before the password is checked, under a lock, so
  // parallel guesses cannot all pass the same count.
  const id = await store.atomic(async (tx) => {
    await tx.rows(
      "SELECT pg_advisory_xact_lock(hashtextextended($1,12))",
      account,
    );
    // Bounded purge of the oldest rows, whatever account they belong to.
    await tx.rows(
      "DELETE FROM auth_throttle WHERE id IN (SELECT id FROM auth_throttle ORDER BY id LIMIT 20 FOR UPDATE SKIP LOCKED) AND created_at<clock_timestamp()-interval '30 days' RETURNING id",
    );
    const seen = await tx.one<{ pair: number; all: number; known: boolean }>(
      `SELECT count(*) FILTER(WHERE NOT succeeded AND ip_key=$2 AND created_at>clock_timestamp()-interval '15 minutes')::int pair,
 count(*) FILTER(WHERE NOT succeeded AND created_at>clock_timestamp()-interval '15 minutes')::int "all",
 coalesce(bool_or(succeeded AND ip_key=$2),false) known FROM auth_throttle WHERE account_key=$1`,
      account,
      source,
    );
    if (seen!.pair >= 10 || (seen!.all >= 20 && !seen!.known))
      throw new TooManyRequestsError();
    return (await tx.one<{ id: string }>(
      "INSERT INTO auth_throttle(account_key,ip_key) VALUES($1,$2) RETURNING id",
      account,
      source,
    ))!.id;
  });
  return () =>
    store.rows(
      "UPDATE auth_throttle SET succeeded=true WHERE id=$1 RETURNING id",
      id,
    );
}
