import { demoContent } from "./demo.js";
import { readConfig } from "../config/env.js";
import { Store } from "../modules/identity/store.js";
import { connect } from "./connection.js";
import { importCatalog, integrity, manifest } from "./catalog.js";
async function main() {
  const action = process.argv[2];
  if (action === "sources") {
    const rows = manifest();
    console.log({
      entries: rows.length,
      officialURLs: new Set(rows.map((x) => x.url).filter(Boolean)).size,
    });
    return;
  }
  const c = readConfig();
  if (
    c.NODE_ENV !== "development" ||
    c.DB_HOST !== "127.0.0.1" ||
    c.DB_PORT !== 5432 ||
    c.DB_NAME !== "clinica_racing_team_dev" ||
    c.DB_USER !== "crt_dev"
  )
    throw Error("Development only");
  const store = new Store(connect(c));
  try {
    if (action === "catalog" || action === "demo")
      console.log(
        await importCatalog(
          store,
          Number(process.argv[3] ?? 100),
          action === "demo",
        ),
      );
    if (action === "editorial") {
      if (process.stdin.isTTY) throw Error("Protected stdin required");
      let input = "";
      for await (const chunk of process.stdin) {
        input += chunk;
        if (input.length > 4096) throw Error("Invalid input");
      }
      await demoContent(store, c, JSON.parse(input));
    }
    console.log(await integrity(store));
    if (action === "status")
      console.log(
        await store.rows(
          "SELECT count(*)::int AS tables FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'",
        ),
      );
  } finally {
    await store.db.close();
  }
}
main().catch((e) => {
  console.error(
    "Import stopped",
    e instanceof Error && e.constructor === Error
      ? e.message
      : "Check data, schema and constraints",
  );
  process.exitCode = 1;
});
