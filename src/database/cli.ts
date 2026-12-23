import { SequelizeStorage, Umzug } from "umzug";
import type { QueryInterface } from "sequelize";
import { readConfig } from "../config/env.js";
import { connect } from "./connection.js";
import { fileURLToPath } from "node:url";
async function run() {
  const action = process.argv[2];
  const seed = action === "seed";
  const db = connect(readConfig());
  try {
    await db.authenticate();
    const runner = new Umzug<QueryInterface>({
      context: db.getQueryInterface(),
      logger: undefined,
      storage: new SequelizeStorage({
        sequelize: db,
        modelName: seed ? "SeedMeta" : "SequelizeMeta",
      }),
      migrations: {
        glob: [
          (seed ? "seeders" : "migrations") + "/[0-9]*.ts",
          { cwd: fileURLToPath(new URL(".", import.meta.url)) },
        ],
      },
    });
    if (action === "status") {
      console.log({
        executed: (await runner.executed()).map((m) => m.name),
        pending: (await runner.pending()).map((m) => m.name),
      });
    } else if (action === "undo") {
      if (!(await runner.executed()).length) throw new Error("Empty history");
      console.log((await runner.down()).map((m) => m.name));
    } else if (action === "migrate" || seed) {
      console.log((await runner.up()).map((m) => m.name));
    } else throw new Error("Invalid action");
  } finally {
    await db.close();
  }
}
run().catch(() => {
  console.error(
    "Database command failed. Check configuration, connectivity and migration history.",
  );
  process.exitCode = 1;
});
