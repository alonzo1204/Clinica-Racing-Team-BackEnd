import { pino } from "pino";
import type { Config } from "./env.js";
export function createLogger(c: Config) {
  const keys = [
    "authorization",
    "cookie",
    "password",
    "token",
    "otp",
    "secret",
    "credentials",
    "phone",
    "email",
    "dni",
    "body",
    "DB_PASSWORD",
    "headers",
    "query",
    "url",
  ];
  return pino({
    level: c.LOG_LEVEL,
    base: { service: c.APP_NAME, version: c.APP_VERSION },
    redact: { paths: keys.flatMap((k) => [k, "*." + k]), remove: true },
  });
}
