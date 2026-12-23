import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { parseConfig } from "../../src/config/env.js";
export const values = {
  ...parseEnv(readFileSync(".env.test.example", "utf8")),
  DB_PASSWORD: "synthetic-test-value",
};
export const config = parseConfig(values);
