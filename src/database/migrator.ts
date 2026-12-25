import { readdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { QueryTypes, type QueryInterface, type Sequelize } from "sequelize";
import { SequelizeStorage, Umzug } from "umzug";

export type Kind = "migrations" | "seeders";
export function runner(db: Sequelize, kind: Kind) {
  return new Umzug<QueryInterface>({
    context: db.getQueryInterface(),
    logger: undefined,
    storage: new SequelizeStorage({
      sequelize: db,
      modelName: kind === "seeders" ? "SeedMeta" : "SequelizeMeta",
    }),
    migrations: {
      glob: [
        kind + "/[0-9]*.{ts,js}",
        {
          cwd: fileURLToPath(new URL(".", import.meta.url)),
          ignore: ["**/*.d.ts"],
        },
      ],
      // The history keeps the .ts name, so the compiled build and the
      // sources agree on what is already applied.
      resolve: ({ name, path, context }) => {
        const load = () => import(pathToFileURL(path!).href);
        return {
          name: name.replace(/\.js$/, ".ts"),
          up: async () => (await load()).up({ context }),
          down: async () => (await load()).down({ context }),
        };
      },
    },
  });
}
export function knownMigrations() {
  return readdirSync(new URL("./migrations/", import.meta.url))
    .filter((f) => /^\d.*\.(ts|js)$/.test(f) && !f.endsWith(".d.ts"))
    .map((f) => f.replace(/\.js$/, ".ts"))
    .sort();
}
async function appliedMigrations(db: Sequelize) {
  const [table] = await db.query<{ found: boolean }>(
    `SELECT to_regclass('"SequelizeMeta"') IS NOT NULL found`,
    { type: QueryTypes.SELECT },
  );
  if (!table?.found) return [];
  const rows = await db.query<{ name: string }>(
    'SELECT name FROM "SequelizeMeta"',
    { type: QueryTypes.SELECT },
  );
  return rows.map((r) => r.name);
}
// Migrations this build needs and the database lacks. A database ahead of the
// build is compatible, because migrations are additive.
export async function pendingMigrations(db: Sequelize) {
  const applied = new Set(await appliedMigrations(db));
  return knownMigrations().filter((name) => !applied.has(name));
}
// One migrator at a time. A second one fails instead of queueing.
export async function migrate(db: Sequelize) {
  return db.transaction(async (transaction) => {
    await db.query("SET LOCAL idle_in_transaction_session_timeout=0", {
      transaction,
    });
    const [lock] = await db.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_xact_lock(2026122418) locked",
      { type: QueryTypes.SELECT, transaction },
    );
    if (!lock?.locked) throw new Error("Another migration is running");
    const applied = new Set(await appliedMigrations(db));
    const known = knownMigrations();
    const last = known.reduce((n, name, i) => (applied.has(name) ? i : n), -1);
    if (known.slice(0, last + 1).some((name) => !applied.has(name)))
      throw new Error("Migration history has a gap");
    return (await runner(db, "migrations").up()).map((m) => m.name);
  });
}
