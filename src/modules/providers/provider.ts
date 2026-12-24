import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  HttpError,
  ServiceUnavailableError,
  UnauthorizedError,
  ValidationError,
} from "../../shared/errors/http.js";
import { movement } from "../finance/schema.js";
const ref = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9._-]{1,80}$/);
// Normalized inbound event. Nothing else from a provider payload is stored.
export const providerEvent = z.strictObject({
  externalId: ref,
  transactionId: ref,
  reference: movement.shape.reference,
  channel: movement.shape.channel,
  destination: movement.shape.destination,
  amount: movement.shape.amount,
  currency: movement.shape.currency,
  operationAt: movement.shape.operationAt,
});
export type ProviderEvent = z.infer<typeof providerEvent>;
export type Capability = "events" | "lookup";
export type Lookup = "CONFIRMED" | "NOT_FOUND";
export type Headers = Record<string, string | string[] | undefined>;
export interface PaymentProvider {
  readonly code: string;
  readonly capabilities: readonly Capability[];
  health(): "AVAILABLE" | "DISABLED";
  readonly standby?: string;
  // Throws unless the request is authentic. Never returns unverified data.
  receive(headers: Headers, raw: Buffer): ProviderEvent;
  lookup?(transactionId: string, signal: AbortSignal): Promise<Lookup>;
}
export type Providers = ReadonlyMap<string, PaymentProvider>;
// PayCap is on STANDBY by owner decision: no verified contract exists, so no
// endpoint, signature scheme, payload or credential is assumed. Completing it
// only touches this adapter, never the financial domain.
export const paycapStandby: PaymentProvider = {
  code: "PAYCAP",
  capabilities: [],
  standby: "PROVIDER_NOT_CONFIGURED",
  health: () => "DISABLED",
  receive() {
    throw new HttpError(
      503,
      "PROVIDER_NOT_CONFIGURED",
      "Payment provider is not configured",
    );
  },
};
export const defaultProviders: Providers = new Map([
  [paycapStandby.code, paycapStandby],
]);
export const describeProviders = (providers: Providers) =>
  [...providers.values()].map((p) => ({
    code: p.code,
    status: p.health(),
    reason: p.standby ?? null,
    capabilities: p.capabilities,
  }));
// Deterministic adapter for isolated tests. It refuses to exist elsewhere.
export class TestProvider implements PaymentProvider {
  readonly code = "TEST";
  readonly capabilities: readonly Capability[];
  lookup?: PaymentProvider["lookup"];
  constructor(
    private readonly secret: string,
    lookup?: PaymentProvider["lookup"],
    private readonly now = () => Date.now(),
  ) {
    if (process.env.NODE_ENV !== "test") throw new ServiceUnavailableError();
    this.capabilities = lookup ? ["events", "lookup"] : ["events"];
    if (lookup) this.lookup = lookup;
  }
  health() {
    return "AVAILABLE" as const;
  }
  sign(timestamp: string, raw: Buffer) {
    return createHmac("sha256", this.secret)
      .update(timestamp + ".")
      .update(raw)
      .digest("hex");
  }
  receive(headers: Headers, raw: Buffer) {
    const at = String(headers["x-test-timestamp"] ?? "");
    const given = String(headers["x-test-signature"] ?? "");
    if (
      !/^\d{13}$/.test(at) ||
      Math.abs(this.now() - Number(at)) > 300000 ||
      !/^[a-f0-9]{64}$/.test(given) ||
      !timingSafeEqual(Buffer.from(given), Buffer.from(this.sign(at, raw)))
    )
      throw new UnauthorizedError();
    let body: unknown;
    try {
      body = JSON.parse(raw.toString("utf8"));
    } catch {
      throw new ValidationError();
    }
    const parsed = providerEvent.safeParse(body);
    if (!parsed.success) throw new ValidationError();
    return parsed.data;
  }
}
