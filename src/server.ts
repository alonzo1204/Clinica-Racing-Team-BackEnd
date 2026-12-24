import { createServer } from "node:http";
import { once } from "node:events";
import { createApp } from "./app.js";
import { readConfig } from "./config/env.js";
import { createLogger } from "./config/logger.js";
import { connect } from "./database/connection.js";
import { pendingMigrations } from "./database/migrator.js";
import { providersFrom } from "./modules/notifications/index.js";
import { drain } from "./shared/background.js";
async function start() {
  const config = readConfig();
  if (
    process.env.RAILWAY_ENVIRONMENT_ID &&
    config.CLIENT_IP_SOURCE !== "x-real-ip"
  )
    throw new Error("CLIENT_IP_SOURCE=x-real-ip is required on Railway");
  const log = createLogger(config);
  const db = connect(config);
  // Not ready until the database has every migration this build needs. The
  // answer is remembered: applied migrations do not disappear.
  let current = false;
  const probe = async () => {
    await db.authenticate();
    current ||= !(await pendingMigrations(db)).length;
    if (!current) throw new Error("Database schema is behind");
  };
  const { verification } = providersFrom(config, (entry) =>
    log.info(entry, "provider send"),
  );
  const server = createServer(
    createApp(config, probe, log, { db, providers: verification }),
  );
  let stopping = false;
  async function stop() {
    if (stopping) return;
    stopping = true;
    log.info("shutdown started");
    const timer = setTimeout(() => {
      log.fatal("shutdown timeout");
      process.exit(1);
    }, 10000);
    try {
      if (server.listening)
        await new Promise<void>((resolve, reject) =>
          server.close((err) => (err ? reject(err) : resolve())),
        );
    } finally {
      await drain();
      await db.close();
      clearTimeout(timer);
    }
    log.info("shutdown complete");
  }
  const shutdown = () => {
    stop().catch(() => {
      log.fatal("shutdown failed");
      process.exitCode = 1;
    });
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  try {
    await db.authenticate();
    if (stopping) return;
    server.listen(config.PORT, config.HOST);
    await once(server, "listening");
    log.info({ port: config.PORT }, "HTTP ready");
  } catch {
    log.fatal("PostgreSQL or HTTP initialization failed");
    process.exitCode = 1;
    await stop();
  }
}
start().catch(() => {
  console.error("Startup failed. Check environment configuration.");
  process.exitCode = 1;
});
