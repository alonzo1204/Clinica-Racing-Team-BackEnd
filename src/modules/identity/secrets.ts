import { randomBytes, createHash } from "node:crypto";
import { argon2id, hash, verify } from "argon2";
import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";
import { UnauthorizedError } from "../../shared/errors/http.js";
export const password = z
  .string()
  .min(12)
  .max(128)
  .refine((p) => p.trim().length >= 12);
export const email = z.email().max(254).toLowerCase();
export const passwordHash = (value: string) =>
  hash(password.parse(value), {
    type: argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });
export const matches = (encoded: string, value: string) =>
  verify(encoded, value);
export const opaque = () => randomBytes(32).toString("base64url");
export const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const issuer = "crt-identity",
  audience = "crt-admin";
export class Tokens {
  constructor(
    private readonly key: Uint8Array,
    private readonly target: "crt-customer" | "crt-admin" = audience,
  ) {}
  async sign(admin: string, session: string) {
    return new SignJWT({ sid: session })
      .setProtectedHeader({ alg: "HS256", typ: "at+jwt" })
      .setIssuer(issuer)
      .setAudience(this.target)
      .setSubject(admin)
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(this.key);
  }
  async read(raw: string) {
    try {
      const { payload } = await jwtVerify(raw, this.key, {
        issuer,
        audience: this.target,
        algorithms: ["HS256"],
        typ: "at+jwt",
        requiredClaims: ["sub", "sid", "exp", "iat"],
        maxTokenAge: "5m",
      });
      return {
        admin: z.uuid().parse(payload.sub),
        session: z.uuid().parse(payload.sid),
      };
    } catch {
      throw new UnauthorizedError();
    }
  }
}
