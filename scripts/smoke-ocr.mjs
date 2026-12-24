// Runs inside the production image: recognises a synthetic Spanish receipt read
// from stdin with the installed Tesseract.
import assert from "node:assert/strict";
import { tesseract } from "/app/dist/modules/ocr/engine.js";
import { parse } from "/app/dist/modules/ocr/parse.js";
const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const started = Date.now();
const { fields } = parse(
  await tesseract("/usr/bin/tesseract").recognize(
    Buffer.concat(chunks),
    AbortSignal.timeout(30000),
  ),
);
assert.equal(fields.amount?.value, "20.50");
assert.equal(fields.currency?.value, "PEN");
assert.equal(fields.reference?.value, "12345678");
assert.equal(fields.date?.value, "2026-12-24");
console.log(
  "OCR ok",
  Date.now() - started + " ms",
  Math.round(process.resourceUsage().maxRSS / 1024) + " MB parent RSS",
);
