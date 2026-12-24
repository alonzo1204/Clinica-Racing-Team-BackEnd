import { describe, it, expect } from "vitest";
import { parseConfig, assertTestTarget } from "../../src/config/env.js";
import { config, values } from "../helpers/config.js";
describe("configuration", () => {
  it("parses ports and explicit SSL values", () => {
    expect(config.DB_PORT).toBe(55432);
    expect(config.DB_SSL).toBe(false);
    expect(parseConfig({ ...values, DB_SSL: "true" }).DB_SSL).toBe(true);
  });
  it.each(["DB_PASSWORD", "DB_USER", "PORT", "CORS_ORIGINS"])(
    "requires %s",
    (key) => {
      expect(() => parseConfig({ ...values, [key]: undefined })).toThrow(key);
    },
  );
  it.each([
    { DB_SSL: "yes" },
    { PORT: "0" },
    { CORS_ORIGINS: "*" },
    { APP_TIMEZONE: "wrong" },
  ])("rejects %o", (change) => {
    expect(() => parseConfig({ ...values, ...change })).toThrow();
  });
  it.each([
    { DB_NAME: "production" },
    { DB_NAME: "clinica_racing_team_dev" },
    { DB_HOST: "localhost" },
    { DB_PORT: 5432 },
    { DB_USER: "postgres" },
    { NODE_ENV: "production" },
  ] as const)("denies %o", (change) => {
    expect(() => assertTestTarget({ ...config, ...change })).toThrow();
  });
});
describe("production hardening", () => {
  const production = {
    ...values,
    NODE_ENV: "production",
    DB_NAME: "clinica",
    DB_USER: "app",
    DB_PORT: "5432",
    CORS_ORIGINS: "https://example.test",
  };
  it("requires TLS to a remote database", () => {
    expect(() => parseConfig(production)).not.toThrow();
    const remote = { ...production, DB_HOST: "db.internal.test" };
    expect(() => parseConfig(remote)).toThrow("TLS");
    expect(() => parseConfig({ ...remote, DB_SSL: "true" })).not.toThrow();
  });
  it("keeps proxy trust and time tolerance off and bounded", () => {
    expect(parseConfig(values)).toMatchObject({
      TRUST_PROXY_HOPS: 0,
      RECONCILIATION_TIME_TOLERANCE_SECONDS: 0,
    });
    for (const bad of [
      { TRUST_PROXY_HOPS: "6" },
      { TRUST_PROXY_HOPS: "true" },
      { RECONCILIATION_TIME_TOLERANCE_SECONDS: "301" },
      { RECONCILIATION_TIME_TOLERANCE_SECONDS: "-1" },
    ])
      expect(() => parseConfig({ ...values, ...bad })).toThrow();
  });
});
