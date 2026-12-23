import { it, expect } from "vitest";
import sharp from "sharp";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { prepare, sanitize } from "../../src/modules/media/image.js";
import { LocalStorage } from "../../src/modules/media/storage.js";
import { config, values } from "../helpers/config.js";
import { parseConfig } from "../../src/config/env.js";
import { patch } from "../../src/modules/settings/settings.schema.js";
const image = () =>
  sharp({
    create: { width: 24, height: 12, channels: 3, background: "green" },
  });
it("validates byte, pixel, dimension and format limits", async () => {
  const data = await image().png().toBuffer();
  for (const limit of [
    { MEDIA_MAX_BYTES: 10 },
    { MEDIA_MAX_PIXELS: 50 },
    { MEDIA_MAX_DIMENSION: 20 },
  ])
    await expect(
      prepare({ ...config, ...limit }, data, "image/png", false),
    ).rejects.toMatchObject({ status: 413 });
  for (const input of [
    Buffer.from("<svg/>"),
    data.subarray(0, 24),
    Buffer.from("invalid"),
  ])
    await expect(
      prepare(config, input, "image/png", false),
    ).rejects.toMatchObject({ status: 400 });
  await expect(
    prepare(config, data, "image/jpeg", false),
  ).rejects.toMatchObject({ status: 400 });
  expect(() => parseConfig({ ...values, MEDIA_QUALITY: "120" })).toThrow();
  expect(() => parseConfig({ ...values, MEDIA_MEDIUM: "200" })).toThrow();
});
it("auto rotates JPEG, removes EXIF and preserves proportions without upscaling", async () => {
  const jpg = await image().jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const result = await prepare(
    { ...config, MEDIA_THUMBNAIL: 8 },
    jpg,
    "image/jpeg",
    false,
  );
  expect(result.details.thumbnail).toMatchObject({ width: 4, height: 8 });
  const meta = await sharp(result.outputs.get("large")).metadata();
  expect(meta).toMatchObject({ format: "webp", width: 12, height: 24 });
  expect(meta.exif).toBeUndefined();
  const webp = await image().webp().toBuffer();
  expect(
    (await prepare(config, webp, "image/webp", true)).outputs.get("original"),
  ).toEqual(webp);
});
it("confines storage, forbids overwrite and requires temporal authorization", async () => {
  expect(() => new LocalStorage("unused", "production")).toThrow();
  expect(sanitize("../../secret.png")).toBe("secret.png");
  const root = await mkdtemp(join(tmpdir(), "crt-unit-"));
  const disk = new LocalStorage(root, "test");
  const key = "private/" + randomUUID() + ".original";
  try {
    for (const bad of [
      "../foo",
      "/etc/passwd",
      "C:\\outside",
      "public/../" + key,
      "private/%2e%2e",
      "public/" + randomUUID() + ".original",
    ]) {
      await expect(disk.read(bad)).rejects.toThrow();
      await expect(disk.remove(bad)).rejects.toThrow();
    }
    await disk.write(key, Buffer.from("test"));
    await expect(disk.write(key, Buffer.from("other"))).rejects.toThrow();
    await expect(
      disk.temporary(key, new Date(0), async () => true),
    ).rejects.toThrow();
    await expect(
      disk.temporary(key, new Date(Date.now() + 10000), async () => false),
    ).rejects.toThrow();
    expect((await disk.read(key)).toString()).toBe("test");
    await disk.remove(key);
    await disk.remove(key);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
it("rejects empty updates, unsafe links, impossible coordinates and overlapping hours", () => {
  for (const changes of [
    {},
    { ruc: "xx" },
    { location: { latitude: 93, longitude: 0 } },
    { social: { facebook: "javascript:alert(1)" } },
    {
      hours: {
        mon: [
          { open: "10:00", close: "12:00" },
          { open: "11:00", close: "14:00" },
        ],
      },
    },
    { JWT_SECRET: "forbidden" },
  ])
    expect(patch.safeParse({ version: 0, ...changes }).success).toBe(false);
});
