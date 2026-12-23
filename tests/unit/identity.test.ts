import { it, expect, vi } from "vitest";
import { config } from "../helpers/config.js";
import { Tokens } from "../../src/modules/identity/secrets.js";
import { randomUUID } from "node:crypto";
import {
  phone,
  normalize,
  checkProviders,
} from "../../src/modules/verification/provider.js";
import { Verification } from "../../src/modules/verification/engine.js";
import { Store } from "../../src/modules/identity/store.js";
import { connect } from "../../src/database/connection.js";
it("rejects expired access tokens and wrong signing keys", async () => {
  const key = new Tokens(Buffer.from(config.JWT_SECRET, "hex"));
  vi.useFakeTimers();
  try {
    const jwt = await key.sign(randomUUID(), randomUUID());
    await expect(
      new Tokens(Buffer.from(config.OTP_SECRET, "hex")).read(jwt),
    ).rejects.toThrow();
    vi.advanceTimersByTime(301000);
    await expect(key.read(jwt)).rejects.toThrow();
  } finally {
    vi.useRealTimers();
  }
});
it("rejects test adapters outside tests", () => {
  expect(() =>
    checkProviders("production", {
      SMS_OTP: { kind: "test", mode: "local", send: async () => "accepted" },
    }),
  ).toThrow();
});
it("normalizes E.164 and rejects invalid destinations", () => {
  expect(phone.parse("+51 987 654 321")).toBe("+51987654321");
  expect(phone.parse("+1 415 555 2671")).toBe("+14155552671");
  for (const v of ["987654321", "+51 123", "bad"])
    expect(phone.safeParse(v).success).toBe(false);
  expect(() => normalize("EMAIL_LINK", "a@")).toThrow();
});
it("fails closed without provider", async () => {
  const db = connect(config);
  try {
    const engine = new Verification(new Store(db), config);
    expect(
      await engine.request({
        subject: "admin:synthetic",
        purpose: "PHONE_VERIFICATION",
        channel: "SMS_OTP",
        ip: "local",
        destination: "+51987654321",
      }),
    ).toBe(false);
  } finally {
    await db.close();
  }
});
