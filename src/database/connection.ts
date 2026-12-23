import { Sequelize } from "sequelize";
import { assertTestTarget, type Config } from "../config/env.js";
import { databaseOptions } from "../config/database.js";
const testConnections = new WeakSet<Sequelize>();
export function isTestConnection(db: Sequelize) {
  return testConnections.has(db);
}
export function connect(c: Config) {
  if (c.NODE_ENV === "test") assertTestTarget(c);
  const db = new Sequelize(
    c.DB_NAME,
    c.DB_USER,
    c.DB_PASSWORD,
    databaseOptions(c),
  );
  if (c.NODE_ENV === "test") testConnections.add(db);
  return db;
}
