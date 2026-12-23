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
