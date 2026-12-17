import { readFileSync } from "node:fs";

/**
 * The database used by the integration tests (`npm run test:db`). It is a
 * separate database from the archive and from the e2e database, and every
 * helper refuses to touch a database whose name does not end in "_test".
 */
export function testDatabaseUrl(): string {
  if (process.env.TEST_DATABASE_URL) return guard(process.env.TEST_DATABASE_URL);
  let base = process.env.DATABASE_URL;
  if (!base) {
    try {
      base = /^DATABASE_URL=(.*)$/m.exec(readFileSync(".env", "utf8"))?.[1]?.trim().replace(/^["']|["']$/g, "");
    } catch {
      /* no .env */
    }
  }
  if (!base) throw new Error("Set TEST_DATABASE_URL (a database whose name ends in _test).");
  const u = new URL(base);
  u.pathname = "/nascar_rewritten_unit_test";
  return guard(u.toString());
}

export function guard(url: string): string {
  const name = new URL(url).pathname.slice(1);
  if (!name.endsWith("_test")) throw new Error(`Refusing to use "${name}" for tests: test databases must end in _test.`);
  return url;
}
