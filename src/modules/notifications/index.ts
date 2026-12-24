import type { Config } from "../../config/env.js";
import type { Adapter } from "../delivery/processor.js";
import type { Providers } from "../verification/provider.js";
import { htmlDocument, resend, verificationEmail } from "./email.js";
import { twilio } from "./sms.js";
import type { Fetch, Log } from "./result.js";

// Real channels exist only when explicitly enabled and fully configured.
export function providersFrom(
  c: Config,
  log?: Log,
  request: Fetch = fetch,
): { verification?: Providers; email?: Adapter } {
  if (!c.EMAIL_ENABLED && !c.SMS_ENABLED) return {};
  if (c.NODE_ENV === "test" && request === fetch)
    throw Error("Tests never call a real provider");
  const verification: Providers = {};
  let email: Adapter | undefined;
  if (c.EMAIL_ENABLED) {
    const send = resend(
      { apiKey: c.RESEND_API_KEY, from: c.EMAIL_FROM },
      request,
      log,
    );
    verification.EMAIL_LINK = verification.EMAIL_OTP = verificationEmail(
      send,
      c.PUBLIC_SITE_ORIGIN,
    );
    email = {
      kind: "real",
      send: (message) =>
        send({
          to: message.destination,
          subject: message.subject,
          text: message.text,
          html: htmlDocument(message.body.split("\n")),
          key: "delivery/" + message.key,
          signal: message.signal,
        }),
    };
  }
  if (c.SMS_ENABLED)
    verification.SMS_OTP = twilio(
      {
        accountSid: c.TWILIO_ACCOUNT_SID,
        keySid: c.TWILIO_API_KEY_SID,
        keySecret: c.TWILIO_API_KEY_SECRET,
        from: c.TWILIO_FROM,
        messagingServiceSid: c.TWILIO_MESSAGING_SERVICE_SID,
        prefixes: c.SMS_ALLOWED_PREFIXES,
      },
      request,
      log,
    );
  return { verification, ...(email ? { email } : {}) };
}
