import { existsSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { tesseract } from "../../src/modules/ocr/engine.js";
import { parse } from "../../src/modules/ocr/parse.js";

const binary = process.env.OCR_TESSERACT_PATH ?? "";
// Real local recognition of a synthetic receipt. Skipped without Tesseract.
describe.skipIf(!binary || !existsSync(binary))("Tesseract runtime", () => {
  it("reads amount, currency, reference and date in Spanish", async () => {
    const lines = [
      "Transferencia exitosa",
      "S/ 20.50",
      "24 de dic 2026",
      "Número de operación 12345678",
    ];
    const image = await sharp(
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="500"><rect width="100%" height="100%" fill="white"/>${lines
          .map(
            (text, i) =>
              `<text x="40" y="${90 + i * 100}" font-family="Arial" font-size="48">${text}</text>`,
          )
          .join("")}</svg>`,
      ),
    )
      .png()
      .toBuffer();
    const result = parse(
      await tesseract(binary).recognize(image, AbortSignal.timeout(30000)),
    );
    expect(result.fields.amount?.value).toBe("20.50");
    expect(result.fields.currency?.value).toBe("PEN");
    expect(result.fields.reference?.value).toBe("12345678");
    expect(result.fields.date?.value).toBe("2026-12-24");
    for (const field of Object.values(result.fields))
      expect(field.confidence).toBeGreaterThan(0);
  }, 40000);
});
