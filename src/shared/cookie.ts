import type { Config } from "../config/env.js";
// Refresh cookies. "none" is for a frontend on another site; partitioned keeps
// it working where third-party cookies are blocked. Writes stay protected by
// the Origin allow list and the X-CRT-CSRF header.
export function sessionCookie(c: Pick<Config, "SESSION_COOKIE_SAME_SITE">) {
  const base = { secure: true, httpOnly: true, path: "/" } as const;
  return c.SESSION_COOKIE_SAME_SITE === "none"
    ? { ...base, sameSite: "none" as const, partitioned: true }
    : { ...base, sameSite: "strict" as const };
}
