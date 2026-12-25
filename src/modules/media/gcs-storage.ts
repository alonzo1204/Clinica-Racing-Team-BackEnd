import { importPKCS8, SignJWT } from "jose";
import {
  NotFoundError,
  ServiceUnavailableError,
} from "../../shared/errors/http.js";
import { assertStorageKey, type StorageProvider } from "./storage.js";

// Cloud Storage (the bucket behind Firebase Storage) through its JSON API, signed
// with a service account. The bucket stays private: only this process reads it.
const API = "https://storage.googleapis.com";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/devstorage.read_write";

export interface ServiceAccount {
  client_email: string;
  private_key: string;
}

/** The value is a secret: errors never repeat it. */
export function serviceAccount(base64: string): ServiceAccount {
  try {
    const json = JSON.parse(Buffer.from(base64, "base64").toString("utf8"));
    if (
      typeof json.client_email === "string" &&
      typeof json.private_key === "string"
    )
      return json;
  } catch {
    // Reported below.
  }
  throw new Error("Invalid configuration: MEDIA_CREDENTIALS_BASE64");
}

export class CloudStorage implements StorageProvider {
  private token?: { value: string; expires: number };
  constructor(
    private bucket: string,
    private account: ServiceAccount,
    private send: typeof fetch = fetch,
  ) {}

  private async authorization() {
    if (this.token && Date.now() < this.token.expires)
      return "Bearer " + this.token.value;
    const assertion = await new SignJWT({ scope: SCOPE })
      .setProtectedHeader({ alg: "RS256", typ: "JWT" })
      .setIssuer(this.account.client_email)
      .setAudience(TOKEN_URL)
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(await importPKCS8(this.account.private_key, "RS256"));
    const reply = await this.send(TOKEN_URL, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
    });
    if (!reply.ok) throw new ServiceUnavailableError();
    const data = (await reply.json()) as {
      access_token: string;
      expires_in: number;
    };
    this.token = {
      value: data.access_token,
      expires: Date.now() + (data.expires_in - 60) * 1000,
    };
    return "Bearer " + data.access_token;
  }

  private object(key: string) {
    assertStorageKey(key);
    return `${API}/storage/v1/b/${this.bucket}/o/${encodeURIComponent(key)}`;
  }

  async write(key: string, bytes: Buffer) {
    assertStorageKey(key);
    // Generation 0: create only, never overwrite.
    const query = new URLSearchParams({
      uploadType: "media",
      name: key,
      ifGenerationMatch: "0",
    });
    const reply = await this.send(
      `${API}/upload/storage/v1/b/${this.bucket}/o?${query}`,
      {
        method: "POST",
        headers: {
          Authorization: await this.authorization(),
          "Content-Type": "application/octet-stream",
        },
        body: new Uint8Array(bytes),
      },
    );
    if (!reply.ok) throw new ServiceUnavailableError();
  }

  async read(key: string) {
    const url = this.object(key) + "?alt=media";
    const reply = await this.send(url, {
      headers: { Authorization: await this.authorization() },
    });
    // Not ENOENT on purpose: a missing object or a mistaken bucket name must
    // answer 404 without marking the asset as damaged.
    if (reply.status === 404) throw new NotFoundError();
    if (!reply.ok) throw new ServiceUnavailableError();
    return Buffer.from(await reply.arrayBuffer());
  }

  async temporary(
    key: string,
    deadline: Date,
    authorize: () => Promise<boolean>,
  ) {
    if (!(await authorize()) || Date.now() >= deadline.getTime())
      throw new NotFoundError();
    return this.read(key);
  }

  async remove(key: string) {
    const reply = await this.send(this.object(key), {
      method: "DELETE",
      headers: { Authorization: await this.authorization() },
    });
    if (!reply.ok && reply.status !== 404) throw new ServiceUnavailableError();
  }
}
