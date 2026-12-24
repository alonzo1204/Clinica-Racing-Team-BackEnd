import type { Config } from "../../config/env.js";
import { ForbiddenError } from "../../shared/errors/http.js";
import type { Severity } from "../automation/incidents.js";
export type SendResult =
  | { outcome: "SENT"; externalId: string }
  | { outcome: "TEMPORARY"; error: string; retryAfter?: number }
  | { outcome: "PERMANENT" | "UNCERTAIN"; error: string };
export type Transport = (
  chatId: string,
  text: string,
  signal: AbortSignal,
) => Promise<SendResult>;
export type Telegram = {
  enabled: boolean;
  chats: readonly string[];
  minSeverity: Severity;
  transport?: Transport;
};
// The request never left this machine: a retry cannot duplicate the message.
const unsent = new Set([
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNREFUSED",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "UND_ERR_CONNECT_TIMEOUT",
]);
type Body = {
  ok?: boolean;
  result?: { message_id?: number };
  parameters?: { retry_after?: number };
};
// Official Bot API sendMessage. Fixed host, no redirects. The token is part of
// the URL, so no error object or URL is ever returned, stored or logged.
export function telegramTransport(
  token: string,
  fetcher: typeof fetch = fetch,
): Transport {
  return async (chatId, text, signal) => {
    let response: Response;
    try {
      response = await fetcher(
        "https://api.telegram.org/bot" + token + "/sendMessage",
        {
          method: "POST",
          redirect: "error",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, text }),
          signal,
        },
      );
    } catch (e) {
      const code = (e as { cause?: { code?: string } }).cause?.code;
      return code && unsent.has(code)
        ? { outcome: "TEMPORARY", error: "NETWORK_UNREACHABLE" }
        : { outcome: "UNCERTAIN", error: "NO_RESPONSE" };
    }
    const body = (await response.json().catch(() => undefined)) as
      Body | undefined;
    if (response.ok && body?.ok && Number.isInteger(body.result?.message_id))
      return { outcome: "SENT", externalId: String(body.result!.message_id) };
    if (response.status === 429) {
      const wait = Number(body?.parameters?.retry_after);
      return {
        outcome: "TEMPORARY",
        error: "RATE_LIMITED",
        retryAfter: wait > 0 ? Math.min(Math.ceil(wait), 3600) : 60,
      };
    }
    if (response.status >= 400 && response.status < 500)
      return {
        outcome: "PERMANENT",
        error:
          response.status === 401 || response.status === 404
            ? "BAD_CREDENTIALS"
            : "REJECTED",
      };
    return { outcome: "UNCERTAIN", error: "PROVIDER_ERROR" };
  };
}
export function telegramFrom(c: Config): Telegram {
  const ready =
    c.TELEGRAM_ENABLED &&
    !!c.TELEGRAM_BOT_TOKEN &&
    c.TELEGRAM_CHAT_IDS.length > 0;
  return {
    enabled: c.TELEGRAM_ENABLED,
    chats: c.TELEGRAM_CHAT_IDS,
    minSeverity: c.TELEGRAM_MIN_SEVERITY,
    // Tests never reach the real provider, whatever the environment says.
    transport:
      ready && c.NODE_ENV !== "test"
        ? telegramTransport(c.TELEGRAM_BOT_TOKEN)
        : undefined,
  };
}
export function testTelegram(
  transport: Transport,
  chats: readonly string[] = ["1001"],
  minSeverity: Severity = "ERROR",
): Telegram {
  if (process.env.NODE_ENV !== "test") throw new ForbiddenError();
  return { enabled: true, chats, minSeverity, transport };
}
