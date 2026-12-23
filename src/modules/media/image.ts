import sharp from "sharp";
import { createHash } from "node:crypto";
import type { Config } from "../../config/env.js";
import { HttpError, ValidationError } from "../../shared/errors/http.js";
export const purposes = [
  "branding",
  "banner",
  "service",
  "gallery",
  "product",
  "motorcycle",
  "prize",
  "raffle",
  "payment_qr",
  "receipt",
] as const;
export type Purpose = (typeof purposes)[number];
export const variants = ["thumbnail", "medium", "large"] as const;
export type Variant = (typeof variants)[number] | "original";
export const checksum = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
export function sanitize(name: string) {
  return (
    (name.split(/[\\/]/).pop() || "image")
      .normalize("NFKC")
      .replace(/[^a-zA-Z0-9._-]/g, "_")
      .replace(/^\.+/, "")
      .slice(0, 100) || "image"
  );
}
export function tooLarge() {
  return new HttpError(413, "PAYLOAD_TOO_LARGE", "Image exceeds limits");
}
export async function prepare(
  c: Config,
  bytes: Buffer,
  mime: string,
  privateFile: boolean,
) {
  if (!Buffer.isBuffer(bytes) || !bytes.length) throw new ValidationError();
  if (bytes.length > c.MEDIA_MAX_BYTES) throw tooLarge();
  try {
    const sig = bytes.subarray(0, 12).toString("hex");
    if (!(
      (mime === "image/jpeg" && sig.startsWith("ffd8ff")) ||
      (mime === "image/png" && sig.startsWith("89504e470d0a1a0a")) ||
      (mime === "image/webp" && /^52494646.{8}57454250$/.test(sig))
    ))
      throw new ValidationError();
    const image = sharp(bytes, {
      failOn: "warning",
      limitInputPixels: c.MEDIA_MAX_PIXELS,
      sequentialRead: true,
    }).timeout({ seconds: 10 });
    const meta = await image.metadata();
    if (
      !["jpeg", "png", "webp"].includes(meta.format) ||
      mime !== "image/" + meta.format ||
      (meta.pages ?? 1) !== 1
    )
      throw new ValidationError();
    if (
      Math.max(meta.width, meta.height) > c.MEDIA_MAX_DIMENSION ||
      meta.width * meta.height > c.MEDIA_MAX_PIXELS
    )
      throw tooLarge();
    const outputs = new Map<Variant, Buffer>();
    const details: Record<
      string,
      { width: number; height: number; bytes: number; checksum: string }
    > = {};
    if (privateFile) {
      // Force full decode without transforming the stored evidence.
      await image.stats();
      outputs.set("original", bytes);
    } else {
      const sizes = {
        thumbnail: c.MEDIA_THUMBNAIL,
        medium: c.MEDIA_MEDIUM,
        large: c.MEDIA_LARGE,
      };
      for (const variant of variants) {
        const size = sizes[variant];
        const { data, info } = await image
          .clone()
          .rotate()
          .resize({
            width: size,
            height: size,
            fit: "inside",
            withoutEnlargement: true,
          })
          .webp({ quality: c.MEDIA_QUALITY })
          .toBuffer({ resolveWithObject: true });
        outputs.set(variant, data);
        details[variant] = {
          width: info.width,
          height: info.height,
          bytes: info.size,
          checksum: checksum(data),
        };
      }
    }
    return {
      width: meta.width,
      height: meta.height,
      mime: "image/" + meta.format,
      checksum: checksum(bytes),
      outputs,
      details,
    };
  } catch (e) {
    if (e instanceof HttpError) throw e;
    if (e instanceof Error && e.message.includes("pixel limit"))
      throw tooLarge();
    throw new ValidationError();
  }
}
