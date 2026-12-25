import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { z } from "zod";
const nonempty = z.string().trim().min(1);
const positive = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number)
  .pipe(z.int().positive().max(2147483647));
const port = positive.pipe(z.number().max(65535));
const origin = z
  .string()
  .trim()
  .refine((value) => {
    try {
      const url = new URL(value);
      return (
        ["http:", "https:"].includes(url.protocol) &&
        url.origin === value &&
        !value.includes("*")
      );
    } catch {
      return false;
    }
  });
const secret = z.string().regex(/^[a-f0-9]{64}$/);
const loopback = ["127.0.0.1", "::1", "localhost"];
const flag = z
  .enum(["true", "false"])
  .default("false")
  .transform((s) => s === "true");
const optional = (pattern: RegExp) => z.string().regex(pattern).default("");
export const isLoopback = (host: string) => loopback.includes(host);
// Railway private networking is already encrypted (WireGuard) and never leaves
// the project, so it is the one remote target that may skip TLS.
const isPrivateNetwork = (host: string) => host.endsWith(".railway.internal");
const schema = z.object({
  DB_POOL_MAX: z
    .string()
    .regex(/^([2-9]|[1-4]\d|50)?$/)
    .transform((s) => (s ? Number(s) : undefined))
    .optional(),
  // Where the client address comes from. Railway documents X-Real-IP.
  CLIENT_IP_SOURCE: z.enum(["socket", "x-real-ip"]).default("socket"),
  // "none" only when the frontend is served from another site.
  SESSION_COOKIE_SAME_SITE: z.enum(["strict", "none"]).default("strict"),
  // Cloud Storage for uploaded images. Both empty: no storage in production.
  MEDIA_BUCKET: optional(/^([a-z0-9][a-z0-9._-]{1,200}[a-z0-9])?$/),
  MEDIA_CREDENTIALS_BASE64: optional(/^[A-Za-z0-9+/=]{0,8000}$/),
  EMAIL_ENABLED: flag,
  RESEND_API_KEY: optional(/^[A-Za-z0-9_-]{0,200}$/),
  EMAIL_FROM: optional(
    /^(|[^<>\r\n@]{1,60} <[^<>@\s]+@[^<>@\s]+>|[^<>@\s]+@[^<>@\s]+)$/,
  ),
  SMS_ENABLED: flag,
  TWILIO_ACCOUNT_SID: optional(/^(AC[a-f0-9]{32})?$/),
  TWILIO_API_KEY_SID: optional(/^(SK[a-f0-9]{32})?$/),
  TWILIO_API_KEY_SECRET: optional(/^[A-Za-z0-9]{0,100}$/),
  TWILIO_FROM: optional(/^(\+[1-9]\d{6,14})?$/),
  TWILIO_MESSAGING_SERVICE_SID: optional(/^(MG[a-f0-9]{32})?$/),
  SMS_ALLOWED_PREFIXES: z
    .string()
    .default("+51")
    .transform((s) => s.split(",").map((x) => x.trim()))
    .pipe(z.array(z.string().regex(/^\+[1-9]\d{0,4}$/)).min(1)),
  // Allowed gap between declared and verified payment time, manual review only.
  RECONCILIATION_TIME_TOLERANCE_SECONDS: z
    .string()
    .regex(/^(0|[1-9]\d{0,2})$/)
    .default("0")
    .transform(Number)
    .pipe(z.number().max(300)),
  // Number of reverse proxies in front of the API. 0 ignores X-Forwarded-For.
  TRUST_PROXY_HOPS: z
    .string()
    .regex(/^[0-5]$/)
    .default("0")
    .transform(Number),
  CMS_HTTPS_ORIGINS: z
    .string()
    .default("")
    .transform((s) => (s.trim() ? s.split(",") : []))
    .pipe(z.array(origin.refine((x) => x.startsWith("https://")))),
  MEDIA_MAX_BYTES: positive.pipe(z.number().max(16777216)).default(10485760),
  MEDIA_MAX_PIXELS: positive.pipe(z.number().max(40000000)).default(25000000),
  MEDIA_MAX_DIMENSION: positive.pipe(z.number().max(16000)).default(10000),
  MEDIA_THUMBNAIL: positive.pipe(z.number().max(1024)).default(320),
  MEDIA_MEDIUM: positive.pipe(z.number().max(2048)).default(800),
  MEDIA_LARGE: positive.pipe(z.number().max(4096)).default(1600),
  MEDIA_QUALITY: positive.pipe(z.number().max(100)).default(82),
  // Activation needs a verified contract and owner authorization in code.
  PAYCAP_ENABLED: z.literal("false").default("false"),
  OCR_TESSERACT_PATH: z.string().default(""),
  TELEGRAM_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((s) => s === "true"),
  TELEGRAM_BOT_TOKEN: z
    .string()
    .regex(/^([0-9]{5,20}:[A-Za-z0-9_-]{30,80})?$/)
    .default(""),
  // The only possible destinations. No API can add or replace them.
  TELEGRAM_CHAT_IDS: z
    .string()
    .default("")
    .transform((s) => (s.trim() ? s.split(",").map((x) => x.trim()) : []))
    .pipe(z.array(z.string().regex(/^-?[0-9]{1,20}$/)).max(10)),
  TELEGRAM_MIN_SEVERITY: z
    .enum(["INFO", "WARNING", "ERROR", "CRITICAL"])
    .default("ERROR"),
  JWT_SECRET: secret,
  OTP_SECRET: secret,
  SMS_DAILY_LIMIT: z
    .string()
    .regex(/^(0|[1-9]\d{0,5})$/)
    .transform(Number),
  NODE_ENV: z.enum(["development", "test", "production"]),
  APP_NAME: nonempty,
  APP_VERSION: nonempty,
  APP_TIMEZONE: nonempty.refine((zone) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: zone });
      return true;
    } catch {
      return false;
    }
  }),
  PUBLIC_SITE_ORIGIN: z
    .union([z.literal(""), origin.refine((x) => x.startsWith("https://"))])
    .default(""),
  APP_CURRENCY: z.string().regex(/^[A-Z]{3}$/),
  HOST: nonempty,
  PORT: port,
  API_PREFIX: z.string().regex(/^\/api\/v[1-9]\d*$/),
  LOG_LEVEL: z.enum([
    "fatal",
    "error",
    "warn",
    "info",
    "debug",
    "trace",
    "silent",
  ]),
  DB_HOST: nonempty,
  DB_PORT: port,
  DB_NAME: nonempty,
  DB_USER: nonempty,
  DB_PASSWORD: z.string().refine((s) => s.trim().length > 0),
  DB_SSL: z.enum(["true", "false"]).transform((s) => s === "true"),
  CORS_ORIGINS: z
    .string()
    .transform((s) => s.split(","))
    .pipe(z.array(origin).min(1)),
  HTTP_BODY_LIMIT: z.string().regex(/^[1-9]\d{0,4}(kb|mb)$/),
  RATE_LIMIT_WINDOW_MS: positive,
  RATE_LIMIT_MAX_REQUESTS: positive,
});
export type Config = z.infer<typeof schema>;
export function assertTestTarget(c: Config) {
  if (
    c.NODE_ENV !== "test" ||
    c.DB_HOST !== "127.0.0.1" ||
    c.DB_PORT !== 55432 ||
    c.DB_NAME !== "clinica_racing_team_test" ||
    c.DB_USER !== "crt_test"
  )
    throw new Error("Unauthorized test database");
}
// DATABASE_URL is an alternative spelling of the DB_* variables. Both may be
// present only when they name exactly the same database.
function withDatabaseUrl(values: Record<string, string | undefined>) {
  const raw = values.DATABASE_URL?.trim();
  if (!raw) return values;
  let parts: Record<string, string>;
  try {
    const url = new URL(raw);
    if (
      !["postgres:", "postgresql:"].includes(url.protocol) ||
      url.search ||
      url.hash
    )
      throw Error();
    parts = {
      DB_HOST: url.hostname.replace(/^\[|\]$/g, ""),
      DB_PORT: url.port || "5432",
      DB_NAME: decodeURIComponent(url.pathname.slice(1)),
      DB_USER: decodeURIComponent(url.username),
      DB_PASSWORD: decodeURIComponent(url.password),
    };
  } catch {
    // The value holds a password, so it is never echoed.
    throw new Error("Invalid configuration: DATABASE_URL");
  }
  for (const [key, value] of Object.entries(parts))
    if (values[key]?.trim() && values[key] !== value)
      throw new Error("Conflicting database configuration: " + key);
  return { ...values, ...parts };
}
export function parseConfig(
  values: Record<string, string | undefined>,
): Config {
  values = withDatabaseUrl(values);
  const result = schema.safeParse(values);
  if (!result.success)
    throw new Error(
      "Invalid configuration: " +
        result.error.issues.map((i) => i.path.join(".")).join(", "),
    );
  const c = result.data;
  if (c.MEDIA_THUMBNAIL > c.MEDIA_MEDIUM || c.MEDIA_MEDIUM > c.MEDIA_LARGE)
    throw Error("Invalid media sizes");
  if (c.JWT_SECRET === c.OTP_SECRET) throw Error("Separate secrets required");
  if (
    c.NODE_ENV === "production" &&
    c.CORS_ORIGINS.some((s) => !s.startsWith("https://"))
  )
    throw Error("HTTPS required");
  if (
    c.NODE_ENV === "production" &&
    !c.DB_SSL &&
    !isLoopback(c.DB_HOST) &&
    !isPrivateNetwork(c.DB_HOST)
  )
    throw Error("Database TLS required");
  // A workstation must never reach a cloud database by accident: the host
  // decides, not the environment name.
  if (
    c.NODE_ENV === "development" &&
    !isLoopback(c.DB_HOST) &&
    values.ALLOW_REMOTE_DATABASE !== "true"
  )
    throw Error("Development requires a local database");
  if (
    c.EMAIL_ENABLED &&
    !(c.RESEND_API_KEY && c.EMAIL_FROM && c.PUBLIC_SITE_ORIGIN)
  )
    throw Error("Invalid configuration: email");
  if (
    c.SMS_ENABLED &&
    !(
      c.TWILIO_ACCOUNT_SID &&
      c.TWILIO_API_KEY_SID &&
      c.TWILIO_API_KEY_SECRET &&
      !c.TWILIO_FROM !== !c.TWILIO_MESSAGING_SERVICE_SID &&
      c.SMS_DAILY_LIMIT > 0
    )
  )
    throw Error("Invalid configuration: sms");
  if (c.NODE_ENV === "test") assertTestTarget(c);
  else if (
    c.DB_NAME.endsWith("_test") ||
    c.DB_USER === "crt_test" ||
    (c.NODE_ENV === "production" && c.DB_NAME.endsWith("_dev"))
  )
    throw new Error("Database environment mismatch");
  return c;
}
// A cloud database is used from inside the platform. Anywhere else it takes a
// deliberate variable, whatever NODE_ENV says.
export function assertHostAllowed(
  c: Config,
  env: Record<string, string | undefined>,
) {
  if (
    !isLoopback(c.DB_HOST) &&
    !env.RAILWAY_ENVIRONMENT_ID &&
    env.ALLOW_REMOTE_DATABASE !== "true"
  )
    throw new Error("Remote database not authorized on this machine");
  return c;
}
export function readConfig() {
  const file = process.env.NODE_ENV === "test" ? ".env.test" : ".env";
  const values = {
    ...(existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {}),
    ...process.env,
  };
  return assertHostAllowed(parseConfig(values), values);
}
