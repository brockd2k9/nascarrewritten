/**
 * Create an administrator or reset an existing one's password.
 *   npm run admin:create -- --email you@example.com --name "Your Name"
 * The password is read from the ADMIN_PASSWORD_NEW environment variable or
 * prompted for (input hidden is not available in all terminals, so prefer the env var).
 */
import "dotenv/config";
import { createInterface } from "node:readline/promises";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { hashPassword, MIN_PASSWORD_LENGTH } from "../src/lib/auth/password";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const email = (arg("email") ?? (await rl.question("Email: "))).trim().toLowerCase();
    const name = (arg("name") ?? "Administrator").trim();
    const password = process.env.ADMIN_PASSWORD_NEW ?? (await rl.question(`Password (min ${MIN_PASSWORD_LENGTH} chars): `));
    if (!email.includes("@")) throw new Error("A valid email is required.");
    if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
    const passwordHash = await hashPassword(password);
    const user = await db.adminUser.upsert({
      where: { email },
      create: { email, name, passwordHash, role: "ADMIN" },
      update: { passwordHash, isActive: true },
    });
    await db.adminSession.deleteMany({ where: { userId: user.id } });
    console.log(`✓ Administrator ${email} is ready. Existing sessions were signed out.`);
  } finally {
    rl.close();
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
