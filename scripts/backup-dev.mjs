import { Client } from "pg";
import {
  mkdirSync,
  statSync,
  existsSync,
  readFileSync,
  copyFileSync,
  constants,
} from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { parseEnv } from "node:util";
async function run() {
  // Task Scheduler starts in another folder: always work from the repository.
  process.chdir(fileURLToPath(new URL("..", import.meta.url)));
  const file = existsSync(".env.local") ? ".env.local" : ".env";
  const env = parseEnv(readFileSync(file, "utf8"));
  for (const [key, value] of Object.entries({
    NODE_ENV: "development",
    DB_HOST: "127.0.0.1",
    DB_NAME: "clinica_racing_team_dev",
    DB_USER: "crt_dev",
    DB_SSL: "false",
  })) {
    if (
      env[key] !== value ||
      (process.env[key] !== undefined && process.env[key] !== value)
    )
      throw Error();
  }
  // The local port is configurable. Host, database and role stay fixed.
  const port = Number(env.DB_PORT);
  if (!/^[1-9]\d{0,4}$/.test(env.DB_PORT) || port > 65535) throw Error();
  if (
    (process.env.DB_PORT !== undefined &&
      process.env.DB_PORT !== env.DB_PORT) ||
    !env.DB_PASSWORD ||
    process.env.DB_PASSWORD ||
    process.env.PGOPTIONS ||
    process.env.PGSERVICE
  )
    throw Error();
  const client = new Client({
    host: env.DB_HOST,
    port,
    database: env.DB_NAME,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
  });
  await client.connect();
  try {
    const row = await client.query(
      "SELECT 1 FROM pg_database d JOIN pg_roles r ON d.datdba=r.oid WHERE d.datname=current_database() AND current_database()='clinica_racing_team_dev' AND r.rolname=current_user AND current_user='crt_dev' AND NOT r.rolsuper AND NOT r.rolcreatedb AND NOT r.rolcreaterole AND current_schema()='public' AND current_setting('server_encoding')='UTF8' AND host(inet_server_addr())='127.0.0.1' AND inet_server_port()=$1",
      [port],
    );
    if (row.rowCount !== 1) throw Error();
  } finally {
    await client.end();
  }
  const folder = join(homedir(), "CRT-Backups");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const target = join(
    folder,
    "clinica_racing_team_dev-" + Date.now() + ".dump",
  );
  const bin = join(process.env.ProgramFiles, "PostgreSQL", "18", "bin");
  const dump = spawnSync(
    join(bin, "pg_dump.exe"),
    [
      "-w",
      "-h",
      env.DB_HOST,
      "-p",
      String(port),
      "-U",
      env.DB_USER,
      "-Fc",
      "-f",
      target,
      env.DB_NAME,
    ],
    { windowsHide: true, env: { ...process.env, PGPASSWORD: env.DB_PASSWORD } },
  );
  if (
    dump.status !== 0 ||
    statSync(target).size === 0 ||
    spawnSync(join(bin, "pg_restore.exe"), ["--list", target], {
      windowsHide: true,
    }).status !== 0
  )
    throw Error();
  if (file !== ".env" && !existsSync(".env"))
    copyFileSync(file, ".env", constants.COPYFILE_EXCL);
  console.log("Verified database and backup:", target);
}
run().catch(() => {
  console.error(
    "Development identity or backup check failed. Stop before migration.",
  );
  process.exitCode = 1;
});
