import { isLoopback, readConfig } from "../config/env.js";
import { connect } from "./connection.js";
import { migrate, runner } from "./migrator.js";
async function run() {
  const action = process.argv[2];
  if (!["migrate", "status", "undo", "seed"].includes(action!))
    throw new Error("Invalid action");
  const config = readConfig();
  const onRailway = !!process.env.RAILWAY_ENVIRONMENT_ID;
  const local = isLoopback(config.DB_HOST) && !onRailway;
  // Reverting or seeding a cloud database is never a supported operation.
  if ((action === "undo" || action === "seed") && !local)
    throw new Error("Refused outside a local database");
  // .env may point the application at a cloud database; changing its schema
  // still takes a variable typed for that run.
  if (
    action === "migrate" &&
    !local &&
    !onRailway &&
    process.env.ALLOW_REMOTE_DATABASE !== "true"
  )
    throw new Error("Remote migration not authorized");
  const db = connect({
    ...config,
    // The migration lock holds one connection while migrations use others.
    DB_POOL_MAX: Math.max(config.DB_POOL_MAX ?? 3, 3),
  });
  try {
    await db.authenticate();
    if (action === "migrate") console.log(await migrate(db));
    else if (action === "seed")
      console.log((await runner(db, "seeders").up()).map((m) => m.name));
    else {
      const migrations = runner(db, "migrations");
      if (action === "status")
        console.log({
          executed: (await migrations.executed()).map((m) => m.name),
          pending: (await migrations.pending()).map((m) => m.name),
        });
      else {
        if (!(await migrations.executed()).length)
          throw new Error("Empty history");
        console.log((await migrations.down()).map((m) => m.name));
      }
    }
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
