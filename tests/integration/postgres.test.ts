import { existsSync } from "node:fs";
import { it, expect } from "vitest";
import request from "supertest";
import { readConfig, assertTestTarget } from "../../src/config/env.js";
import { connect } from "../../src/database/connection.js";
import { createApp } from "../../src/app.js";
it.skipIf(!existsSync(".env.test"))(
  "verifies isolated PostgreSQL identity and HTTP readiness",
  async () => {
    const c = readConfig();
    assertTestTarget(c);
    const db = connect(c);
    try {
      const [rows] = await db.query(
        "SELECT current_database() AS name, current_user AS role",
      );
      expect(rows).toEqual([{ name: c.DB_NAME, role: c.DB_USER }]);
      await request(createApp(c, () => db.authenticate()))
        .get(c.API_PREFIX + "/health/ready")
        .expect(200);
    } finally {
      await db.close();
    }
  },
  10000,
);
