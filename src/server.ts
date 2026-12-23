import { createServer } from "node:http";
import { once } from "node:events";
import { createApp } from "./app.js";
import { readConfig } from "./config/env.js";
import { createLogger } from "./config/logger.js";
import { connect } from "./database/connection.js";
async function start() {
  const config = readConfig();
  const log = createLogger(config);
  const db = connect(config);
  const probe = () => db.authenticate();
  const server = createServer(createApp(config, probe, log, { db }));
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
    await probe();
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
