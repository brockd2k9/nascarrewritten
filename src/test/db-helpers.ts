import { db } from "@/lib/db";
import { guard } from "./db-url";

/** Empty every table and recreate the structural minimum (universe clock, premier series, one administrator). */
export async function resetDatabase() {
  guard(process.env.DATABASE_URL!);
  const tables = await db.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await db.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);
  await db.universeSetting.create({ data: { id: 1, currentDate: new Date(Date.UTC(1992, 1, 1)), siteTitle: "NASCAR Rewritten" } });
  await db.series.create({ data: { slug: "cup", name: "Premier Series", isPremier: true } });
  const admin = await db.adminUser.create({ data: { email: "tester@example.test", name: "Tester", passwordHash: "x" } });
  return { id: admin.id };
}
