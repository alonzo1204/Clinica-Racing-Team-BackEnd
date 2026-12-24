export type Line = { text: string; confidence: number };
export type Field = { value: string; confidence: number };
export type Extraction = {
  status: "COMPLETED" | "UNREADABLE" | "INCOMPLETE" | "CONFLICTING";
  fields: Partial<
    Record<
      | "amount"
      | "currency"
      | "reference"
      | "date"
      | "time"
      | "institution"
      | "channel"
      | "destination",
      Field
    >
  >;
};
const months = "ene feb mar abr may jun jul ago sep oct nov dic".split(" ");
// Exact decimal text. Money is never converted to floating point.
function decimal(raw: string) {
  const m = raw.match(
    /^(\d{1,3}(?:,\d{3})+|\d{1,3}(?:\.\d{3})+|\d+)(?:([.,])(\d{1,2}))?$/,
  );
  if (!m) return;
  const whole = m[1]!.replace(/[.,]/g, "").replace(/^0+(?=\d)/, "");
  return whole + "." + (m[3] ?? "").padEnd(2, "0");
}
function date(text: string) {
  let m = text.match(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b/);
  let parts: [string, number, string] | undefined;
  if (m) parts = [m[1]!, Number(m[2]), m[3]!];
  else {
    m = text.match(
      /\b(\d{1,2})\s+(?:de\s+)?([a-z]{3})[a-z]*\.?\s+(?:de\s+)?(20\d{2})\b/i,
    );
    if (m) parts = [m[1]!, months.indexOf(m[2]!.toLowerCase()) + 1, m[3]!];
  }
  if (!parts) return;
  const [d, mo, y] = parts;
  if (mo < 1 || mo > 12 || Number(d) < 1 || Number(d) > 31) return;
  return y + "-" + String(mo).padStart(2, "0") + "-" + d.padStart(2, "0");
}
// Candidates only. The result is evidence to review, never proof of payment.
export function parse(lines: Line[]): Extraction {
  const usable = lines.filter((l) => l.text.trim());
  const mean =
    usable.reduce((sum, l) => sum + l.confidence, 0) / (usable.length || 1);
  if (!usable.length || mean < 40) return { status: "UNREADABLE", fields: {} };
  const found = new Map<string, Field[]>();
  const add = (key: string, value: string | undefined, confidence: number) => {
    if (!value) return;
    const list = found.get(key) ?? [];
    if (!list.some((f) => f.value === value))
      list.push({ value, confidence: Math.round(confidence) });
    found.set(key, list);
  };
  usable.forEach((line, i) => {
    const t = line.text,
      c = line.confidence;
    for (const m of t.matchAll(/(S\/\.?|US\$|USD|PEN)\s*([\d.,]*\d)/gi)) {
      add("amount", decimal(m[2]!), c);
      add("currency", /US/i.test(m[1]!) ? "USD" : "PEN", c);
    }
    const label = t.match(
      /(?:operaci[oó]n|transacci[oó]n|referencia)\b\D{0,12}?([0-9]{4,20})?\s*$/i,
    );
    if (label)
      add(
        "reference",
        label[1] ?? usable[i + 1]?.text.match(/^\s*([0-9]{4,20})\s*$/)?.[1],
        c,
      );
    add("date", date(t), c);
    const time = t.match(/\b(\d{1,2}):(\d{2})\s*([ap])\.?\s*m\b/i);
    if (time)
      add(
        "time",
        String(
          (Number(time[1]) % 12) + (time[3]!.toLowerCase() === "p" ? 12 : 0),
        ).padStart(2, "0") +
          ":" +
          time[2],
        c,
      );
    const bank = t.match(/\b(BCP|BBVA|Interbank|Scotiabank|BanBif)\b/i);
    if (bank) add("institution", bank[1]!.toUpperCase(), c);
    if (/\byape/i.test(t)) add("channel", "YAPE", c);
    if (/\bplin/i.test(t)) add("channel", "PLIN", c);
    if (/transferencia/i.test(t)) add("channel", "BANK_TRANSFER", c);
    // Only the last digits of a destination are kept.
    const dest = t.match(/(?:\*{2,}|x{3,})[\s*x-]*(\d{3,4})\b/i);
    if (dest) add("destination", "***" + dest[1], c);
  });
  const fields: Extraction["fields"] = {};
  for (const [key, list] of found)
    fields[key as keyof Extraction["fields"]] = list[0]!;
  const conflicting = ["amount", "currency", "reference", "date"].some(
    (k) => (found.get(k)?.length ?? 0) > 1,
  );
  return {
    status: conflicting
      ? "CONFLICTING"
      : fields.amount && fields.reference
        ? "COMPLETED"
        : "INCOMPLETE",
    fields,
  };
}
