import type { Provider } from "../verification/provider.js";
import { messageId, timeout, type Fetch, type Log } from "./result.js";

// Twilio Programmable Messaging, not Verify: the code, expiry, attempts and
// one-time use already live in the verification engine. There is no
// idempotency key, so a message is never retried automatically.
export function twilio(
  settings: {
    accountSid: string;
    keySid: string;
    keySecret: string;
    from: string;
    messagingServiceSid: string;
    prefixes: string[];
  },
  request: Fetch,
  log: Log = () => undefined,
): Provider {
  const url =
    "https://api.twilio.com/2010-04-01/Accounts/" +
    settings.accountSid +
    "/Messages.json";
  const authorization =
    "Basic " +
    Buffer.from(settings.keySid + ":" + settings.keySecret).toString("base64");
  return {
    kind: "real",
    mode: "local",
    // Checked before a challenge is reserved, so foreign numbers cannot use up
    // the daily quota.
    accepts: (destination) =>
      settings.prefixes.some((p) => destination.startsWith(p)),
    async send(input) {
      const form = new URLSearchParams({
        To: input.destination,
        Body:
          "Clinica Racing Team: tu codigo es " +
          input.secret +
          ". Vence en 5 minutos. No lo compartas.",
        // A code that waited longer than its own expiry is useless.
        ValidityPeriod: "300",
        ...(settings.messagingServiceSid
          ? { MessagingServiceSid: settings.messagingServiceSid }
          : { From: settings.from }),
      });
      let status: number | undefined;
      let delivery: "accepted" | "failed";
      let reference: string | undefined;
      let uncertain: boolean;
      try {
        const response = await request(url, {
          method: "POST",
          redirect: "error",
          signal: timeout(input.signal),
          headers: {
            Authorization: authorization,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: form.toString(),
        });
        status = response.status;
        const body = (await response.json().catch(() => ({}))) as {
          sid?: unknown;
          status?: unknown;
        };
        reference = messageId(body.sid);
        uncertain = status >= 500 || (response.ok && !reference);
        delivery =
          uncertain ||
          (response.ok &&
            body.status !== "failed" &&
            body.status !== "undelivered")
            ? "accepted"
            : "failed";
      } catch {
        uncertain = true;
        delivery = "accepted";
      }
      log({
        provider: "twilio",
        outcome: uncertain
          ? "UNCERTAIN"
          : delivery === "accepted"
            ? "SENT"
            : status === 429
              ? "TEMPORARY"
              : "PERMANENT",
        ...(status ? { status } : {}),
      });
      return { delivery, ...(reference ? { reference } : {}) };
    },
  };
}
