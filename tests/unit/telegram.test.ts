import { describe, expect, it } from "vitest";
import { parseConfig } from "../../src/config/env.js";
import {
  telegramFrom,
  telegramTransport,
} from "../../src/modules/operations/telegram.js";
import { values } from "../helpers/config.js";

const token = "123456789:" + "A".repeat(35);
const reply = (status: number, body: unknown) =>
  (async () =>
    new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const send = (fetcher: typeof fetch) =>
  telegramTransport(token, fetcher)("1001", "texto", AbortSignal.timeout(1000));
const network = (code?: string) =>
  (async () => {
    throw Object.assign(TypeError("fetch failed " + token), {
      cause: { code },
    });
  }) as unknown as typeof fetch;

describe("Telegram adapter", () => {
  it("calls only the official sendMessage endpoint without redirects", async () => {
    let seen: [string, RequestInit] | undefined;
    const result = await send((async (url: string, init: RequestInit) => {
      seen = [url, init];
      return new Response(
        JSON.stringify({ ok: true, result: { message_id: 7 } }),
      );
    }) as unknown as typeof fetch);
    expect(result).toEqual({ outcome: "SENT", externalId: "7" });
    expect(seen![0]).toBe(
      "https://api.telegram.org/bot" + token + "/sendMessage",
    );
    expect(seen![1].redirect).toBe("error");
    expect(JSON.parse(seen![1].body as string)).toEqual({
      chat_id: "1001",
      text: "texto",
    });
  });
  it("classifies rate limits, rejections and uncertain outcomes", async () => {
    expect(
      await send(reply(429, { ok: false, parameters: { retry_after: 33 } })),
    ).toEqual({ outcome: "TEMPORARY", error: "RATE_LIMITED", retryAfter: 33 });
    expect(await send(reply(429, { ok: false }))).toMatchObject({
      retryAfter: 60,
    });
    expect(await send(reply(403, { ok: false }))).toEqual({
      outcome: "PERMANENT",
      error: "REJECTED",
    });
    expect(await send(reply(401, { ok: false }))).toMatchObject({
      error: "BAD_CREDENTIALS",
    });
    expect(await send(reply(502, {}))).toMatchObject({ outcome: "UNCERTAIN" });
    expect(await send(reply(200, {}))).toMatchObject({ outcome: "UNCERTAIN" });
    expect(await send(network("ENOTFOUND"))).toMatchObject({
      outcome: "TEMPORARY",
    });
    const lost = await send(network("ECONNRESET"));
    expect(lost).toEqual({ outcome: "UNCERTAIN", error: "NO_RESPONSE" });
    expect(JSON.stringify(lost)).not.toContain(token);
  });
  it("is disabled by default and never builds a real transport in tests", () => {
    expect(telegramFrom(parseConfig(values))).toMatchObject({
      enabled: false,
      chats: [],
      transport: undefined,
    });
    const on = parseConfig({
      ...values,
      TELEGRAM_ENABLED: "true",
      TELEGRAM_BOT_TOKEN: token,
      TELEGRAM_CHAT_IDS: "1001,-100222",
    });
    expect(telegramFrom(on)).toMatchObject({
      enabled: true,
      chats: ["1001", "-100222"],
      transport: undefined,
    });
    expect(
      telegramFrom({ ...on, NODE_ENV: "development" }).transport,
    ).toBeTypeOf("function");
    for (const bad of [
      { TELEGRAM_BOT_TOKEN: "not-a-token" },
      { TELEGRAM_CHAT_IDS: "https://example.test" },
      { TELEGRAM_MIN_SEVERITY: "HIGH" },
    ])
      expect(() => parseConfig({ ...values, ...bad })).toThrow(/TELEGRAM/);
  });
});
