import { describe, expect, it } from "vitest";
import { sessionCookie } from "../../src/shared/cookie.js";
describe("refresh cookie", () => {
  it("is strict by default and cross-site only when configured", () => {
    expect(sessionCookie({ SESSION_COOKIE_SAME_SITE: "strict" })).toEqual({
      secure: true,
      httpOnly: true,
      path: "/",
      sameSite: "strict",
    });
    expect(sessionCookie({ SESSION_COOKIE_SAME_SITE: "none" })).toEqual({
      secure: true,
      httpOnly: true,
      path: "/",
      sameSite: "none",
      partitioned: true,
    });
  });
});
