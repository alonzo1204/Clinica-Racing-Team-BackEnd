import { Sequelize } from "sequelize";
import { assertTestTarget, type Config } from "../config/env.js";
import { databaseOptions } from "../config/database.js";
export function connect(c: Config) {
  if (c.NODE_ENV === "test") assertTestTarget(c);
  return new Sequelize(c.DB_NAME, c.DB_USER, c.DB_PASSWORD, databaseOptions(c));
}
