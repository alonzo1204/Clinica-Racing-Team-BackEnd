import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { z } from "zod";
export const channels = ["EMAIL_LINK", "EMAIL_OTP", "SMS_OTP"] as const;
export type Channel = (typeof channels)[number];
export type Purpose =
  | "ACCOUNT_ACTIVATION"
  | "EMAIL_VERIFICATION"
  | "PHONE_VERIFICATION"
  | "PASSWORD_RESET"
  | "EMAIL_CHANGE"
  | "PHONE_CHANGE"
  | "GUEST_TICKET_ACCESS"
  | "PURCHASE_OWNERSHIP_VERIFICATION"
  | "SENSITIVE_OPERATION_VERIFICATION";
export type Context = {
  subject: string;
  purpose: Purpose;
  channel: Channel;
  destination: string;
  ip: string;
};
export const phone = z
  .string()
  .max(40)
  .transform((input, ctx) => {
    const parsed = parsePhoneNumberFromString(input, { extract: false });
    if (!input.startsWith("+") || !parsed?.isValid() || parsed.ext) {
      ctx.addIssue({ code: "custom", message: "Invalid phone" });
      return z.NEVER;
    }
    return String(parsed.number);
  });
export const normalize = (channel: Channel, value: string) =>
  channel === "SMS_OTP"
    ? phone.parse(value)
    : z.email().toLowerCase().parse(value);
type Delivery = "accepted" | "delivered" | "failed";
type Request = {
  template?: { version: number; body: string };
  destination: string;
  challengeId: string;
  purpose: Purpose;
  channel: Channel;
  signal: AbortSignal;
};
// A real adapter may also report the provider's message identifier.
type LocalResult = Delivery | { delivery: Delivery; reference?: string };
export type Provider = {
  kind: "real" | "test";
  accepts?: (destination: string) => boolean;
} & (
  | {
      mode: "local";
      send: (input: Request & { secret: string }) => Promise<LocalResult>;
    }
  | {
      mode: "managed";
      start: (
        input: Request,
      ) => Promise<{ reference: string; delivery: Delivery }>;
      verify: (
        reference: string,
        code: string,
        signal: AbortSignal,
      ) => Promise<boolean>;
    }
);
export type Providers = Partial<Record<Channel, Provider>>;
export function checkProviders(env: string, providers: Providers) {
  for (const [channel, p] of Object.entries(providers)) {
    if (p.kind !== "real" && env !== "test")
      throw Error("Test adapter not allowed");
    if (channel === "EMAIL_LINK" && p.mode === "managed")
      throw Error("Email links require local digest");
  }
}
