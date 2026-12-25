import type { Options } from "sequelize";
import type { Config } from "./env.js";
export function databaseOptions(c: Config): Options {
  return {
    dialect: "postgres",
    host: c.DB_HOST,
    port: c.DB_PORT,
    logging: false,
    timezone: "+00:00",
    pool: {
      min: 0,
      max: c.DB_POOL_MAX ?? (c.NODE_ENV === "test" ? 2 : 10),
      acquire: 4000,
      idle: 10000,
    },
    dialectOptions: {
      ssl: c.DB_SSL ? { rejectUnauthorized: true } : false,
      connectionTimeoutMillis: 3000,
      statement_timeout: 10000,
      query_timeout: 12000,
      idle_in_transaction_session_timeout: 30000,
      application_name: c.APP_NAME,
    },
    retry: { max: 0 },
  };
}
