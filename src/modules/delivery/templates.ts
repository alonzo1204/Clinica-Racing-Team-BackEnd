const messages = {
  PURCHASE_CONFIRMED: "Tu compra está confirmada.",
  TICKETS_AVAILABLE:
    "Tus participaciones están disponibles en la consulta privada.",
  LEGACY_ENTITLEMENT:
    "Tu derecho de participación está confirmado. Consulta el estado de emisión en tu compra.",
  LEGACY_AVAILABLE:
    "Se completó la emisión de tus participaciones. Ya puedes consultarlas.",
  RESEND:
    "Solicitaste otro aviso de tu compra confirmada. Consulta el estado en el acceso privado.",
  RECOVERY:
    "Usa el desafío de verificación para recuperar el acceso a tu compra. No lo compartas.",
} as const;
export type Kind = keyof typeof messages;
const subjects: Record<Kind, string> = {
  PURCHASE_CONFIRMED: "Compra confirmada",
  TICKETS_AVAILABLE: "Tus participaciones están disponibles",
  LEGACY_ENTITLEMENT: "Derecho de participación confirmado",
  LEGACY_AVAILABLE: "Participaciones emitidas",
  RESEND: "Aviso de tu compra",
  RECOVERY: "Acceso a tu compra",
};
export const subject = (kind: Kind) =>
  subjects[kind] + " · Clínica Racing Team";
export const plain = (
  kind: Kind,
  name: string | null,
  event: string,
  code: string,
) => [name, event, messages[kind], code].filter((x) => !!x).join("\n\n");
const escape = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
export function render(
  kind: Kind,
  name: string | null,
  event: string,
  code: string,
) {
  return [name, event, messages[kind], code]
    .filter((x): x is string => !!x)
    .map(escape)
    .join("\n");
}
