import { it, expect, vi } from "vitest";
import request from "supertest";
import express from "express";
import { z } from "zod";
import { connect } from "../../src/database/connection.js";
import { createApp } from "../../src/app.js";
import { config } from "../helpers/config.js";
import { checkReady } from "../../src/modules/health/health.service.js";
import { handleError } from "../../src/shared/middleware/http.js";
import { createLogger } from "../../src/config/logger.js";
import { validate } from "../../src/shared/validation/request.js";
const base = "/api/v1/health";
const probe = async () => undefined;
const api = request(createApp(config, probe));
it("keeps liveness independent of database", async () => {
  const down = vi.fn(async () => {
    throw Error("private");
  });
  const server = request(createApp(config, down));
  await server
    .get(base + "/live")
    .expect(200, { success: true, data: { status: "live" }, meta: {} });
  expect(down).not.toHaveBeenCalled();
  const r = await server.get(base + "/ready").expect(503);
  expect(r.body.error.code).toBe("SERVICE_UNAVAILABLE");
  expect(r.text).not.toContain("private");
});
it("bounds readiness latency", async () => {
  await expect(
    checkReady(() => new Promise(() => {}), 5),
  ).rejects.toMatchObject({ status: 503 });
});
it("returns minimal health and readiness", async () => {
  await api
    .get(base)
    .expect(200, { success: true, data: { status: "ok" }, meta: {} });
  await api
    .get(base + "/ready")
    .expect(200, { success: true, data: { status: "ready" }, meta: {} });
});
it("correlates not found errors without trusting incoming IDs", async () => {
  const r = await api
    .get("/missing")
    .set("x-request-id", "untrusted")
    .expect(404);
  expect(r.headers["x-request-id"]).toMatch(/^[a-f0-9-]{36}$/);
  expect(r.body.requestId).toBe(r.headers["x-request-id"]);
  expect(r.headers["x-powered-by"]).toBeUndefined();
  expect(r.headers["x-content-type-options"]).toBe("nosniff");
});
it("allows configured origin and preflight", async () => {
  await api
    .options(base)
    .set("Origin", "http://localhost:4200")
    .expect("Access-Control-Allow-Origin", "http://localhost:4200")
    .expect(204);
});
it("rejects unknown origins", async () => {
  await api.get(base).set("Origin", "https://example.invalid").expect(403);
});
it("rejects unexpected query fields", async () => {
  await api.get(base + "?extra=1").expect(400);
});
it("rejects malformed JSON and large requests", async () => {
  await api.post(base).type("json").send("{").expect(400);
  await request(createApp({ ...config, HTTP_BODY_LIMIT: "1kb" }, probe))
    .post(base)
    .send({ x: "a".repeat(1100) })
    .expect(413);
});
it("limits repeated requests", async () => {
  const limited = request(
    createApp({ ...config, RATE_LIMIT_MAX_REQUESTS: 1 }, probe),
  );
  await limited.get("/api/v1/unknown").expect(404);
  await limited.get("/api/v1/unknown").expect(429);
  // Monitors are not throttled by ordinary traffic.
  for (let i = 0; i < 3; i++) await limited.get(base + "/live").expect(200);
});
it("validates body, params and query and hides unexpected failures", async () => {
  const app = express();
  app.use(express.json());
  app.post(
    "/:id",
    validate(
      z.object({
        body: z.object({ value: z.number() }),
        params: z.object({ id: z.literal("ok") }),
        query: z.object({ q: z.literal("ok") }),
      }),
    ),
    () => {
      throw Error("private");
    },
  );
  app.use(handleError(createLogger(config)));
  await request(app).post("/ok?q=ok").send({ value: "bad" }).expect(400);
  await request(app).post("/other?q=ok").send({ value: 1 }).expect(400);
  const r = await request(app).post("/ok?q=ok").send({ value: 1 }).expect(500);
  expect(r.text).not.toContain("private");
});
it("reports automation as unavailable without leaking the cause", async () => {
  // No database is reachable for this application.
  const db = connect({ ...config, DB_PASSWORD: "wrong" });
  const server = request(createApp(config, probe, undefined, { db }));
  const r = await server.get(base + "/automation").expect(503);
  expect(r.body.error).toEqual({
    code: "SERVICE_UNAVAILABLE",
    message: "Service Unavailable",
  });
  await db.close();
});
