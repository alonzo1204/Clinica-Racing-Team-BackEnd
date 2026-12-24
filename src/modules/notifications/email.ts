import type { Purpose, Provider } from "../verification/provider.js";
import {
  messageId,
  timeout,
  type Fetch,
  type Log,
  type Sent,
} from "./result.js";

// Contract: POST https://api.resend.com/emails with an Idempotency-Key that
// Resend honours for 24 hours.
const endpoint = "https://api.resend.com/emails";
export type Email = {
  to: string;
  subject: string;
  text: string;
  html: string;
  key: string;
  signal?: AbortSignal;
};
export function resend(
  settings: { apiKey: string; from: string },
  request: Fetch,
  log: Log = () => undefined,
) {
  return async (mail: Email): Promise<Sent> => {
    let status: number | undefined;
    let result: Sent;
    try {
      const response = await request(endpoint, {
        method: "POST",
        redirect: "error",
        signal: timeout(mail.signal),
        headers: {
          Authorization: "Bearer " + settings.apiKey,
          "Content-Type": "application/json",
          "Idempotency-Key": mail.key,
        },
        body: JSON.stringify({
          from: settings.from,
          to: [mail.to],
          subject: mail.subject,
          text: mail.text,
          html: mail.html,
        }),
      });
      status = response.status;
      const body = (await response.json().catch(() => ({}))) as {
        id?: unknown;
        name?: unknown;
      };
      const id = messageId(body.id);
      if (response.ok)
        result = id
          ? { outcome: "SENT", externalId: id }
          : { outcome: "UNCERTAIN" };
      // Rate limits, quotas and a rejected key or domain can be fixed and
      // retried. The idempotency key makes a retry after 5xx safe.
      else if (
        [401, 403, 429].includes(status) ||
        status >= 500 ||
        body.name === "concurrent_idempotent_requests"
      )
        result = { outcome: "TEMPORARY" };
      else result = { outcome: "PERMANENT" };
    } catch {
      result = { outcome: "UNCERTAIN" };
    }
    log({
      provider: "resend",
      outcome: result.outcome,
      ...(status ? { status } : {}),
    });
    return result;
  };
}
export const escapeHtml = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
// Takes lines that are already escaped.
export const htmlDocument = (lines: string[]) =>
  '<!doctype html><html lang="es"><body>' +
  lines.map((line) => "<p>" + line + "</p>").join("") +
  "</body></html>";

const subjects: Record<Purpose, string> = {
  ACCOUNT_ACTIVATION: "Activa tu cuenta",
  EMAIL_VERIFICATION: "Verifica tu correo",
  PHONE_VERIFICATION: "Verifica tu teléfono",
  PASSWORD_RESET: "Recupera tu contraseña",
  EMAIL_CHANGE: "Confirma tu nuevo correo",
  PHONE_CHANGE: "Confirma tu nuevo teléfono",
  GUEST_TICKET_ACCESS: "Acceso a tus participaciones",
  PURCHASE_OWNERSHIP_VERIFICATION: "Vincula tu compra",
  SENSITIVE_OPERATION_VERIFICATION: "Confirma la operación",
};
// The proof is typed by the customer. It is never placed in a URL.
export function verificationEmail(
  send: ReturnType<typeof resend>,
  site: string,
): Provider {
  return {
    kind: "real",
    mode: "local",
    async send(input) {
      const lines = [
        "Clínica Racing Team",
        subjects[input.purpose] + ".",
        "Copia este código en la página donde lo solicitaste:",
        input.secret,
        "Vence en 5 minutos y solo se puede usar una vez.",
        "Si no lo solicitaste, ignora este mensaje. Sitio: " + site,
      ];
      const sent = await send({
        to: input.destination,
        subject: subjects[input.purpose] + " · Clínica Racing Team",
        text: lines.join("\n\n"),
        html: htmlDocument(lines.map(escapeHtml)),
        key: "verification/" + input.challengeId,
        signal: input.signal,
      });
      // An uncertain send may still arrive, so its code must stay usable.
      return {
        delivery:
          sent.outcome === "SENT" || sent.outcome === "UNCERTAIN"
            ? "accepted"
            : "failed",
        ...(sent.externalId ? { reference: sent.externalId } : {}),
      };
    },
  };
}
