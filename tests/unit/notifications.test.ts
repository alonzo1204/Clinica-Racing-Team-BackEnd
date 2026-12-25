import { describe, expect, it } from "vitest";
import { parseConfig } from "../../src/config/env.js";
import { providersFrom } from "../../src/modules/notifications/index.js";
import type { Fetch } from "../../src/modules/notifications/result.js";
import {
  plain,
  render,
  subject,
} from "../../src/modules/delivery/templates.js";
import { values } from "../helpers/config.js";

// Every call goes to a fake fetch. No provider is ever contacted.
const settings = parseConfig({
  ...values,
  EMAIL_ENABLED: "true",
  RESEND_API_KEY: "re_synthetic",
  EMAIL_FROM: "avisos@example.test",
  PUBLIC_SITE_ORIGIN: "https://example.test",
  SMS_ENABLED: "true",
  TWILIO_ACCOUNT_SID: "AC" + "0".repeat(32),
  TWILIO_API_KEY_SID: "SK" + "0".repeat(32),
  TWILIO_API_KEY_SECRET: "synthetic",
  TWILIO_MESSAGING_SERVICE_SID: "MG" + "0".repeat(32),
});
type Call = { url: string; init: RequestInit };
function fake(status: number, body: object = {}) {
  const calls: Call[] = [];
  const logs: object[] = [];
  const request = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    if (!status) throw new Error("network");
    return new Response(JSON.stringify(body), { status });
  }) as unknown as Fetch;
  return {
    calls,
    logs,
    ...providersFrom(settings, (entry) => logs.push(entry), request),
  };
}
const message = {
  destination: "client@example.test",
  subject: subject("PURCHASE_CONFIRMED"),
  text: plain("PURCHASE_CONFIRMED", "Tienda", "<Sorteo>", "C1"),
  body: render("PURCHASE_CONFIRMED", "Tienda", "<Sorteo>", "C1"),
  key: "event:PURCHASE_CONFIRMED",
  signal: AbortSignal.timeout(5000),
};
const proof = {
  destination: "+51987654321",
  challengeId: "00000000-0000-4000-8000-000000000000",
  purpose: "PHONE_VERIFICATION" as const,
  channel: "SMS_OTP" as const,
  secret: "123456",
  signal: AbortSignal.timeout(5000),
};

describe("provider selection", () => {
  it("adds nothing unless enabled and never uses the network in tests", () => {
    expect(providersFrom(parseConfig(values))).toEqual({});
    expect(() => providersFrom(settings)).toThrow("Tests never call");
  });
});

describe("Resend adapter", () => {
  it("sends escaped Spanish content with an idempotency key", async () => {
    const f = fake(200, { id: "49a3999c-0ce1-4ea6-ab68-afcd6dc2e794" });
    expect(await f.email!.send(message)).toEqual({
      outcome: "SENT",
      externalId: "49a3999c-0ce1-4ea6-ab68-afcd6dc2e794",
    });
    const { url, init } = f.calls[0]!;
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.headers).toMatchObject({
      Authorization: "Bearer re_synthetic",
      "Idempotency-Key": "delivery/event:PURCHASE_CONFIRMED",
    });
    const sent = JSON.parse(init.body as string);
    expect(sent.subject).toBe("Compra confirmada · Clínica Racing Team");
    expect(sent.html).toContain("&lt;Sorteo&gt;");
    expect(sent.html).not.toContain("<Sorteo>");
    expect(sent.text).toContain("<Sorteo>");
    expect(JSON.stringify(f.logs)).not.toContain("example.test");
  });
  it.each([
    [429, {}, "TEMPORARY"],
    [500, {}, "TEMPORARY"],
    [403, { name: "validation_error" }, "TEMPORARY"],
    [409, { name: "concurrent_idempotent_requests" }, "TEMPORARY"],
    [409, { name: "invalid_idempotent_request" }, "PERMANENT"],
    [422, {}, "PERMANENT"],
    [200, {}, "UNCERTAIN"],
    [0, {}, "UNCERTAIN"],
  ])("classifies %i %o as %s", async (status, body, outcome) => {
    expect(await fake(status, body).email!.send(message)).toEqual({ outcome });
  });
  it("puts the proof in the body, never in a link", async () => {
    const f = fake(200, { id: "abc" });
    const provider = f.verification!.EMAIL_LINK!;
    if (provider.mode !== "local") throw Error("Expected local");
    const secret = "s".repeat(43);
    expect(
      await provider.send({
        ...proof,
        channel: "EMAIL_LINK",
        purpose: "PASSWORD_RESET",
        secret,
      }),
    ).toEqual({ delivery: "accepted", reference: "abc" });
    const sent = JSON.parse(f.calls[0]!.init.body as string);
    expect(sent.text).toContain(secret);
    expect(sent.text).not.toContain("=" + secret);
    expect(sent.text).not.toContain("/" + secret);
    expect(JSON.stringify(f.logs)).not.toContain(secret);
  });
});

describe("Twilio adapter", () => {
  const sms = (status: number, body?: object) => {
    const f = fake(status, body);
    const provider = f.verification!.SMS_OTP!;
    if (provider.mode !== "local") throw Error("Expected local");
    return { ...f, provider };
  };
  it("accepts only configured prefixes", () => {
    const { provider } = sms(201);
    expect(provider.accepts!("+51987654321")).toBe(true);
    expect(provider.accepts!("+12025550100")).toBe(false);
  });
  it("sends one short message that expires with the code", async () => {
    const f = sms(201, { sid: "SM123", status: "accepted" });
    expect(await f.provider.send(proof)).toEqual({
      delivery: "accepted",
      reference: "SM123",
    });
    const form = new URLSearchParams(f.calls[0]!.init.body as string);
    expect(form.get("To")).toBe("+51987654321");
    expect(form.get("ValidityPeriod")).toBe("300");
    expect(form.get("MessagingServiceSid")).toBe("MG" + "0".repeat(32));
    expect(form.get("Body")!.length).toBeLessThanOrEqual(160);
    expect(f.calls).toHaveLength(1);
    expect(JSON.stringify(f.logs)).not.toMatch(/123456|987654321/);
  });
  it.each([
    [400, "failed"],
    [429, "failed"],
    [500, "accepted"],
    [0, "accepted"],
  ])("never retries and treats %i as %s", async (status, delivery) => {
    const f = sms(status);
    expect(await f.provider.send(proof)).toEqual({ delivery });
    expect(f.calls).toHaveLength(1);
  });
});
