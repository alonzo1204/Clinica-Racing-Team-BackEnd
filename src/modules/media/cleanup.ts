import { readConfig } from "../../config/env.js";
import { connect } from "../../database/connection.js";
import { Store } from "../identity/store.js";
import { LocalStorage } from "./storage.js";
import { MediaService } from "./media.service.js";
async function run() {
  const config = readConfig();
  const storage = LocalStorage.forEnvironment(config.NODE_ENV);
  const db = connect(config);
  try {
    const media = new MediaService(new Store(db), config, storage);
    console.log({ cleaned: await media.cleanup() });
  } finally {
    await db.close();
  }
}
run().catch(() => {
  console.error("Media cleanup failed. Check environment and storage.");
  process.exitCode = 1;
});
