import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  CloudStorage,
  serviceAccount,
} from "../../src/modules/media/gcs-storage.js";
import { MediaService } from "../../src/modules/media/media.service.js";
import { storageFor } from "../../src/modules/media/storage.js";

const account = {
  client_email: "media@example.iam.gserviceaccount.com",
  private_key: generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  }).privateKey,
};
const encoded = Buffer.from(JSON.stringify(account)).toString("base64");
const key = "public/00000000-0000-4000-8000-000000000001.large";

function fake(status = 200, body = "image") {
  return vi.fn<typeof fetch>(async (url) =>
    String(url).includes("oauth2")
      ? Response.json({ access_token: "token", expires_in: 3600 })
      : new Response(body, { status }),
  );
}

describe("Cloud Storage", () => {
  it("creates without overwriting and reuses its token", async () => {
    const send = fake();
    const storage = new CloudStorage("bucket", account, send);
    await storage.write(key, Buffer.from("image"));
    expect((await storage.read(key)).toString()).toBe("image");

    expect(String(send.mock.calls[1]![0])).toContain("ifGenerationMatch=0");
    expect(String(send.mock.calls[2]![0])).toContain(encodeURIComponent(key));
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("answers 404 without the ENOENT that would damage the asset", async () => {
    const error = await new CloudStorage("bucket", account, fake(404))
      .read(key)
      .catch((e) => e);
    expect(error.status).toBe(404);
    expect(error.code).not.toBe("ENOENT");
  });

  it("reports failures and tolerates removing what is gone", async () => {
    const down = new CloudStorage("bucket", account, fake(500));
    await expect(down.read(key)).rejects.toMatchObject({ status: 503 });
    await expect(down.write(key, Buffer.from("x"))).rejects.toMatchObject({
      status: 503,
    });
    await new CloudStorage("bucket", account, fake(404)).remove(key);
  });

  it("rejects keys it did not build and unreadable credentials", async () => {
    const storage = new CloudStorage("bucket", account, fake());
    await expect(storage.read("../secret")).rejects.toMatchObject({
      status: 404,
    });
    expect(() => serviceAccount("bm90IGpzb24=")).toThrow(
      "Invalid configuration: MEDIA_CREDENTIALS_BASE64",
    );
  });

  it("is used only when bucket and credentials are both set", () => {
    const base = { NODE_ENV: "production", MEDIA_BUCKET: "bucket" };
    expect(storageFor({ ...base, MEDIA_CREDENTIALS_BASE64: "" })).toBeFalsy();
    expect(
      storageFor({ ...base, MEDIA_CREDENTIALS_BASE64: encoded }),
    ).toBeTruthy();
  });
});

describe("media service in production", () => {
  it("uses the storage it is given", async () => {
    const storage = new CloudStorage("bucket", account, fake());
    const service = new MediaService(
      {} as never,
      { NODE_ENV: "production" } as never,
      storage,
    );
    expect(service["provider"]()).toBe(storage);
  });
});
