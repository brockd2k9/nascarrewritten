import { execSync } from "node:child_process";
import { Client } from "pg";

/**
 * Empties and reseeds the e2e database before a run. Refuses to touch any
 * database whose name does not end in "_test", so it can never wipe the
 * real archive.
 */
export default async function globalSetup() {
  const url = process.env.E2E_DATABASE_URL;
  if (!url) throw new Error("Set E2E_DATABASE_URL to the test database the dev server is using (its name must end in _test).");
  const dbName = new URL(url).pathname.slice(1);
  if (!dbName.endsWith("_test")) throw new Error(`Refusing to reset "${dbName}": e2e databases must end in _test.`);

  const client = new Client({ connectionString: url });
  await client.connect();
  const { rows } = await client.query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`,
  );
  if (rows.length) await client.query(`TRUNCATE ${rows.map((r) => `"${r.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);
  await client.end();

  execSync("npx prisma db seed", { stdio: "inherit", env: { ...process.env, DATABASE_URL: url } });
}
