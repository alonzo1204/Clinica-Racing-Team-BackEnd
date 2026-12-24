// Shared by the real adapters. Logs carry the provider, outcome and HTTP status
// only: never a destination, a message body, a code or a credential.
export type Outcome = "SENT" | "TEMPORARY" | "PERMANENT" | "UNCERTAIN";
export type Sent = { outcome: Outcome; externalId?: string };
export type Fetch = typeof fetch;
export type Log = (entry: {
  provider: "resend" | "twilio";
  outcome: Outcome;
  status?: number;
}) => void;
export const messageId = (value: unknown) =>
  typeof value === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(value)
    ? value
    : undefined;
export const timeout = (signal?: AbortSignal, ms = 4000) =>
  signal ?? AbortSignal.timeout(ms);
