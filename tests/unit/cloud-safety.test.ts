import { spawnSync } from "node:child_process";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { assertHostAllowed, parseConfig } from "../../src/config/env.js";
import { createApp } from "../../src/app.js";
import { bounded } from "../../src/modules/media/storage.js";
import { retryOnDeadlock } from "../../src/shared/retry.js";
import { config, values } from "../helpers/config.js";

const cloud = {
  ...values,
  NODE_ENV: "production",
  DB_HOST: "postgres.railway.internal",
  DB_PORT: "5432",
  DB_NAME: "railway",
  DB_USER: "postgres",
  CORS_ORIGINS: "https://example.test",
};
const without = (
  from: Record<string, string | undefined>,
  keys: string[],
): Record<string, string | undefined> =>
  Object.fromEntries(Object.entries(from).filter(([k]) => !keys.includes(k)));
const parts = ["DB_HOST", "DB_PORT", "DB_NAME", "DB_USER", "DB_PASSWORD"];

describe("database environment isolation", () => {
  it("keeps development on a local database", () => {
    for (const DB_HOST of ["proxy.example.test", "db.railway.internal"])
      expect(() =>
        parseConfig({
          ...cloud,
          NODE_ENV: "development",
          DB_HOST,
          DB_NAME: "railway",
        }),
      ).toThrow("local database");
  });
  it("lets development reach a cloud database only when asked", () => {
    expect(() =>
      parseConfig({
        ...cloud,
        NODE_ENV: "development",
        DB_HOST: "proxy.example.test",
        DB_NAME: "railway",
        ALLOW_REMOTE_DATABASE: "true",
      }),
    ).not.toThrow();
  });
  it("allows the private network without TLS and nothing else", () => {
    expect(() => parseConfig(cloud)).not.toThrow();
    expect(() =>
      parseConfig({ ...cloud, DB_HOST: "proxy.example.test" }),
    ).toThrow("TLS");
    expect(() =>
      parseConfig({ ...cloud, DB_HOST: "railway.internal.example.test" }),
    ).toThrow("TLS");
  });
  it("needs a deliberate variable for a cloud host outside the platform", () => {
    const remote = parseConfig(cloud);
    expect(() => assertHostAllowed(remote, {})).toThrow("not authorized");
    for (const env of [
      { RAILWAY_ENVIRONMENT_ID: "synthetic" },
      { ALLOW_REMOTE_DATABASE: "true" },
    ])
      expect(assertHostAllowed(remote, env)).toBe(remote);
    expect(assertHostAllowed(config, {})).toBe(config);
  });
  it("reads DATABASE_URL and rejects a second, different database", () => {
    const url =
      "postgresql://postgres:p%40ss@postgres.railway.internal/railway";
    expect(
      parseConfig({ ...without(cloud, parts), DATABASE_URL: url }),
    ).toMatchObject({
      DB_HOST: "postgres.railway.internal",
      DB_PORT: 5432,
      DB_NAME: "railway",
      DB_PASSWORD: "p@ss",
    });
    expect(() => parseConfig({ ...cloud, DATABASE_URL: url })).toThrow(
      "Conflicting database configuration",
    );
    // A test run that inherits cloud credentials stops before connecting.
    expect(() => parseConfig({ ...values, DATABASE_URL: url })).toThrow(
      "Conflicting",
    );
    expect(() =>
      parseConfig({ ...without(values, parts), DATABASE_URL: url }),
    ).toThrow("Unauthorized test database");
  });
  it("never echoes a malformed DATABASE_URL", () => {
    expect(() =>
      parseConfig({
        ...without(cloud, parts),
        DATABASE_URL: "postgresql://u:secretvalue@h/db?sslmode=disable",
      }),
    ).toThrow(/^Invalid configuration: DATABASE_URL$/);
  });
  it.each(["undo", "seed", "migrate"])(
    "refuses %s against a remote database from a workstation",
    (action) => {
      const env: Record<string, string> = {
        ...(without(cloud, []) as Record<string, string>),
        PATH: process.env.PATH!,
        SystemRoot: process.env.SystemRoot ?? "",
        DB_HOST: "db.example.test",
        DB_SSL: "true",
      };
      const run = spawnSync(
        process.execPath,
        ["--import", "tsx", "src/database/cli.ts", action],
        { env, encoding: "utf8", timeout: 20000 },
      );
      expect(run.status).toBe(1);
      expect(run.stderr).toContain("Database command failed");
    },
    30000,
  );
  it("bounds the pool setting", () => {
    expect(parseConfig({ ...cloud, DB_POOL_MAX: "3" }).DB_POOL_MAX).toBe(3);
    for (const DB_POOL_MAX of ["1", "51", "x"])
      expect(() => parseConfig({ ...cloud, DB_POOL_MAX })).toThrow();
  });
});

describe("provider activation settings", () => {
  const email = {
    EMAIL_ENABLED: "true",
    RESEND_API_KEY: "re_synthetic",
    EMAIL_FROM: "Clinica <avisos@example.test>",
    PUBLIC_SITE_ORIGIN: "https://example.test",
  };
  const sms = {
    SMS_ENABLED: "true",
    TWILIO_ACCOUNT_SID: "AC" + "0".repeat(32),
    TWILIO_API_KEY_SID: "SK" + "0".repeat(32),
    TWILIO_API_KEY_SECRET: "synthetic",
    TWILIO_FROM: "+12025550100",
  };
  it("is disabled by default and needs complete settings", () => {
    expect(config).toMatchObject({ EMAIL_ENABLED: false, SMS_ENABLED: false });
    expect(() => parseConfig({ ...values, ...email, ...sms })).not.toThrow();
    for (const key of Object.keys(email).slice(1))
      expect(() => parseConfig({ ...values, ...email, [key]: "" })).toThrow();
    for (const bad of [
      { TWILIO_API_KEY_SECRET: "" },
      { TWILIO_FROM: "" },
      { TWILIO_MESSAGING_SERVICE_SID: "MG" + "0".repeat(32) },
      { SMS_DAILY_LIMIT: "0" },
    ])
      expect(() => parseConfig({ ...values, ...sms, ...bad })).toThrow("sms");
  });
});

describe("client address behind the platform proxy", () => {
  const limited = async (source: string) => {
    const app = createApp(
      parseConfig({
        ...values,
        CLIENT_IP_SOURCE: source,
        RATE_LIMIT_MAX_REQUESTS: "1",
      }),
      async () => undefined,
    );
    const hit = (ip: string) =>
      request(app).get("/api/v1/nothing").set("X-Real-IP", ip);
    await hit("192.0.2.1");
    return (await hit("192.0.2.2")).status;
  };
  it("uses X-Real-IP only when configured", async () => {
    expect(await limited("socket")).toBe(429);
    expect(await limited("x-real-ip")).toBe(404);
  });
});

describe("storage limits", () => {
  const key =
    "private/" + "0".repeat(8) + "-0000-4000-8000-000000000000.original";
  const inner = {
    write: async () => undefined,
    read: async () => Buffer.from("x"),
    remove: () => new Promise<void>(() => undefined),
    temporary: async () => Buffer.from("x"),
  };
  it("rejects unsafe keys, empty objects and hung adapters", async () => {
    const storage = bounded(inner, 20);
    await expect(storage.read("../secret")).rejects.toThrow();
    await expect(
      storage.read(key.replace("private/", "public/")),
    ).rejects.toThrow();
    await expect(storage.write(key, Buffer.alloc(0))).rejects.toThrow();
    await expect(storage.read(key)).resolves.toEqual(Buffer.from("x"));
    await expect(storage.remove(key)).rejects.toThrow();
  });
});

describe("deadlock retry", () => {
  it("repeats only confirmed rollbacks, a limited number of times", async () => {
    for (const [code, expected] of [
      ["40P01", 3],
      ["23505", 1],
    ] as const) {
      let runs = 0;
      await expect(
        retryOnDeadlock(async () => {
          runs++;
          throw Object.assign(new Error(), { original: { code } });
        }),
      ).rejects.toThrow();
      expect(runs).toBe(expected);
    }
  });
});
