import type { readPublic } from "./settings.service.js";
export function whatsappLink(
  settings: Awaited<ReturnType<typeof readPublic>>,
  parts: (string | null)[],
) {
  if (!settings.whatsapp) return null;
  const message = [settings.whatsappMessage, ...parts]
    .filter(Boolean)
    .join("\n");
  return (
    "https://wa.me/" +
    settings.whatsapp.slice(1) +
    "?text=" +
    encodeURIComponent(message)
  );
}
