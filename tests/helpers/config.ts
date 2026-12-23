import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { parseConfig } from "../../src/config/env.js";
export const values = {
  ...parseEnv(readFileSync(".env.test.example", "utf8")),
  JWT_SECRET: randomBytes(32).toString("hex"),
  OTP_SECRET: randomBytes(32).toString("hex"),
  SMS_DAILY_LIMIT: "10",
  DB_PASSWORD: "synthetic-test-value",
};
export const config = parseConfig(values);
