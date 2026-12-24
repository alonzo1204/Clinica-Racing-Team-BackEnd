import { readConfig } from "../../config/env.js";
import { createLogger } from "../../config/logger.js";
import { connect } from "../../database/connection.js";
import { Store } from "../identity/store.js";
import { LocalStorage } from "../media/storage.js";
import { MediaService } from "../media/media.service.js";
import { tesseract } from "../ocr/engine.js";
import { handlerCodes } from "./handlers.js";
import { telegramFrom } from "../operations/telegram.js";
import { Scheduler, Worker } from "./engine.js";
// Scheduler and worker run outside the HTTP server and share no memory state.
async function run() {
  const action = process.argv[2];
  if (action !== "scheduler" && action !== "worker")
    throw new Error("Invalid action");
  const config = readConfig();
  const log = createLogger(config);
  const db = connect(config);
  const store = new Store(db);
  try {
    await db.authenticate();
    const missing = (
      await store.rows<{ code: string }>(
        "SELECT code FROM automation_definitions WHERE NOT(code=ANY($1::text[]))",
        handlerCodes,
      )
    ).map((r) => r.code);
    if (missing.length) throw new Error("Unregistered automation definitions");
    const supervision = {
      log,
      telegram: telegramFrom(config),
      ocrPath: config.OCR_TESSERACT_PATH,
    };
    const loop =
      action === "scheduler"
        ? new Scheduler(store, supervision)
        : new Worker(store, {
            ...supervision,
            ocr: config.OCR_TESSERACT_PATH
              ? tesseract(config.OCR_TESSERACT_PATH)
              : undefined,
            media: new MediaService(
              store,
              config,
              LocalStorage.forEnvironment(config.NODE_ENV),
            ),
          });
    let stopping = false;
    const shutdown = () => {
      if (stopping) return;
      stopping = true;
      log.info({ action }, "automation shutdown started");
      void loop.stop().then(
        () => log.info({ action }, "automation shutdown complete"),
        () => log.fatal({ action }, "automation shutdown failed"),
      );
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
    log.info({ action }, "automation ready");
    await loop.run();
  } finally {
    await db.close();
  }
}
run().catch(() => {
  console.error(
    "Automation process failed. Check configuration, migrations and registered handlers.",
  );
  process.exitCode = 1;
});
