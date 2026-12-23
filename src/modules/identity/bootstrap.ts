import { readConfig } from "../../config/env.js";
import { connect } from "../../database/connection.js";
import { Store } from "./store.js";
import { bootstrap } from "./accounts.js";
import { newAdmin } from "./schema.js";
async function main() {
  if (process.stdin.isTTY || process.argv.length !== 2)
    throw Error("Protected stdin only");
  let input = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) {
    input += chunk;
    if (input.length > 4096) throw Error("Invalid input");
  }
  const form = newAdmin.parse(JSON.parse(input));
  const db = connect(readConfig());
  try {
    await bootstrap(new Store(db), form);
    console.log("Administrator initialized");
  } finally {
    await db.close();
  }
}
main().catch(() => {
  console.error(
    "Initialization denied. Check input, environment and prior initialization.",
  );
  process.exitCode = 1;
});
