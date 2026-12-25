import { spawn } from "node:child_process";
import { isAbsolute } from "node:path";
import sharp from "sharp";
import type { Line } from "./parse.js";
export interface OcrEngine {
  readonly name: string;
  recognize(image: Buffer, signal: AbortSignal): Promise<Line[]>;
}
const MAX_OUTPUT = 512 * 1024;
export function parseTsv(tsv: string): Line[] {
  const lines = new Map<string, { words: string[]; confidence: number }>();
  for (const row of tsv.split(/\r?\n/).slice(1)) {
    const c = row.split("\t");
    const confidence = Number(c[10]);
    if (c[0] !== "5" || !c[11]?.trim() || !(confidence >= 0)) continue;
    const key = c.slice(1, 5).join(".");
    const line = lines.get(key) ?? { words: [], confidence: 100 };
    line.words.push(c[11]);
    line.confidence = Math.min(line.confidence, confidence);
    lines.set(key, line);
  }
  return [...lines.values()].map((l) => ({
    text: l.words.join(" "),
    confidence: l.confidence,
  }));
}
// Local recognition with an installed Tesseract binary. The image stays on this
// machine and is re-encoded before it reaches the process. No shell is used.
export function tesseract(binary: string): OcrEngine {
  if (!isAbsolute(binary)) throw Error("OCR binary path must be absolute");
  return {
    name: "tesseract",
    async recognize(image, signal) {
      const png = await sharp(image, { limitInputPixels: 40000000 })
        .rotate()
        .resize({
          width: 2000,
          height: 4000,
          fit: "inside",
          withoutEnlargement: true,
        })
        .grayscale()
        .normalise()
        .png()
        .toBuffer();
      return new Promise((resolve, reject) => {
        const child = spawn(binary, ["stdin", "stdout", "-l", "spa", "tsv"], {
          signal,
          windowsHide: true,
          stdio: ["pipe", "pipe", "ignore"],
          // The parser of untrusted images never sees application secrets.
          env: {
            SystemRoot: process.env.SystemRoot,
            PATH: process.env.PATH,
            TESSDATA_PREFIX: process.env.TESSDATA_PREFIX,
            // One recognition uses one CPU.
            OMP_THREAD_LIMIT: "1",
          },
        });
        const chunks: Buffer[] = [];
        let size = 0;
        child.stdout.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_OUTPUT) child.kill();
          else chunks.push(chunk);
        });
        child.on("error", reject);
        child.on("close", (code) => {
          if (code === 0 && size <= MAX_OUTPUT)
            resolve(parseTsv(Buffer.concat(chunks).toString("utf8")));
          else reject(new Error("OCR process failed"));
        });
        child.stdin.on("error", () => undefined);
        child.stdin.end(png);
      });
    },
  };
}
// Boundary only: no client, credentials or network call exists. Sending customer
// evidence outside this machine needs explicit owner approval first.
export const googleVisionDisabled: OcrEngine = {
  name: "google-vision",
  async recognize() {
    throw new Error("PROVIDER_NOT_CONFIGURED");
  },
};
// Difference hash for near duplicates such as recompressed screenshots. A flat
// image carries no signal and returns nothing. Similarity only asks for review.
export async function perceptualHash(image: Buffer) {
  const data = await sharp(image, { limitInputPixels: 40000000 })
    .grayscale()
    .resize(9, 8, { fit: "fill" })
    .raw()
    .toBuffer();
  let bits = "";
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++)
      bits += data[y * 9 + x]! > data[y * 9 + x + 1]! ? "1" : "0";
  const ones = bits.split("1").length - 1;
  return ones < 4 || ones > 60 ? null : bits;
}
