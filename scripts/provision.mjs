import { Client } from "pg";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseEnv } from "node:util";
const host = "127.0.0.1",
  port = 5432,
  user = "crt_dev",
  database = "clinica_racing_team_dev";
const secret = () => randomBytes(32).toString("hex");
async function provision() {
  if (process.stdin.isTTY || existsSync(".env")) throw Error();
  let input = "";
  for await (const chunk of process.stdin) input += chunk;
  const admin = new Client({
    host,
    port,
    user: "postgres",
    database: "postgres",
    password: JSON.parse(input).password,
    connectionTimeoutMillis: 5000,
  });
  await admin.connect();
  try {
    const row = (
      await admin.query(
        "SELECT current_user AS actor, host(inet_server_addr()) AS host,inet_server_port() AS port, current_database() AS db",
      )
    ).rows[0];
    if (
      row.actor !== "postgres" ||
      row.host !== host ||
      row.port !== port ||
      row.db !== "postgres"
    )
      throw Error();
    const existing = (
      await admin.query(
        "SELECT pg_get_userbyid(datdba) AS owner,pg_encoding_to_char(encoding) AS encoding FROM pg_database WHERE datname=$1",
        [database],
      )
    ).rows[0];
    const role = (
      await admin.query(
        "SELECT rolcanlogin AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls) AND NOT EXISTS(SELECT FROM pg_auth_members WHERE member=pg_roles.oid) AS safe FROM pg_roles WHERE rolname=$1",
        [user],
      )
    ).rows[0];
    if (existing && (existing.owner !== user || existing.encoding !== "UTF8"))
      throw Error();
    if (role && (!role.safe || !existsSync(".env.local"))) throw Error();
    if (!existsSync(".env.local")) {
      const data = readFileSync(".env.example", "utf8")
        .replace(/^DB_USER=.*/m, "DB_USER=" + user)
        .replace(
          /^(DB_PASSWORD|JWT_SECRET|OTP_SECRET)=.*/gm,
          (_, key) => key + "=" + secret(),
        );
      writeFileSync(".env.local", data, { flag: "wx", mode: 0o600 });
    }
    const env = parseEnv(readFileSync(".env.local", "utf8"));
    if (
      env.DB_NAME !== database ||
      env.DB_USER !== user ||
      env.DB_HOST !== host ||
      Number(env.DB_PORT) !== port ||
      env.NODE_ENV !== "development" ||
      !/^[0-9a-f]{64}$/.test(env.DB_PASSWORD)
    )
      throw Error();
    if (!role)
      await admin.query(
        "CREATE ROLE crt_dev LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '" +
          env.DB_PASSWORD +
          "'",
      );
    if (!existing) {
      await admin.query(
        "CREATE DATABASE clinica_racing_team_dev OWNER crt_dev ENCODING 'UTF8' TEMPLATE template0",
      );
      await admin.query(
        "REVOKE ALL ON DATABASE clinica_racing_team_dev FROM PUBLIC",
      );
    }
    const db = new Client({
      host,
      port,
      database,
      user,
      password: env.DB_PASSWORD,
    });
    await db.connect();
    try {
      console.log(
        (
          await db.query(
            "SELECT current_database(),current_user,current_setting('server_encoding') AS encoding",
          )
        ).rows[0],
      );
    } finally {
      await db.end();
    }
  } finally {
    await admin.end();
  }
}
provision().catch((e) => {
  console.error(
    "Provisioning stopped",
    /^[A-Z0-9]{5}$/.test(e.code)
      ? e.code
      : e.code === "28P01"
        ? "Authentication failed"
        : "Verify local environment and ownership",
  );
  process.exitCode = 1;
});
