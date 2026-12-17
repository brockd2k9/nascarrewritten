import { execSync } from "node:child_process";
import { Client } from "pg";
import { testDatabaseUrl } from "./db-url";

/** Creates the integration-test database if needed and applies all migrations. */
export default async function setup() {
  const url = testDatabaseUrl();
  const u = new URL(url);
  const name = u.pathname.slice(1);
  u.pathname = "/postgres";
  const admin = new Client({ connectionString: u.toString() });
  await admin.connect();
  const exists = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
  if (!exists.rowCount) await admin.query(`CREATE DATABASE "${name}"`);
  await admin.end();
  execSync("npx prisma migrate deploy", { stdio: "ignore", env: { ...process.env, DATABASE_URL: url } });
}
