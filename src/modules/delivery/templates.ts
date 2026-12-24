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
