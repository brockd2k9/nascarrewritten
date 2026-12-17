/**
 * Bootstrap seed. Creates ONLY the structural minimum:
 *   - the universe clock (February 1, 1992),
 *   - the premier series record (its name history is left for the administrator),
 *   - the first administrator (from ADMIN_EMAIL / ADMIN_PASSWORD) if none exists.
 * It deliberately creates no seasons, races, drivers or results: historical
 * data is entered by the administrator, never invented by code.
 * Safe to run repeatedly.
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { hashPassword, MIN_PASSWORD_LENGTH } from "../src/lib/auth/password";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

async function main() {
  await db.universeSetting.upsert({
    where: { id: 1 },
    create: { id: 1, currentDate: new Date(Date.UTC(1992, 1, 1)), siteTitle: "NASCAR Rewritten" },
    update: {},
  });
  console.log("✓ Universe clock present");

  const premier = await db.series.findFirst({ where: { isPremier: true } });
  if (!premier) {
    await db.series.create({
      data: {
        slug: "cup",
        name: "NASCAR Premier Series",
        shortName: "Cup",
        isPremier: true,
        description: null,
        sortOrder: 0,
      },
    });
    console.log("✓ Created premier series (rename it and add its name history in Admin → Series)");
  } else {
    console.log("✓ Premier series present");
  }

  const admins = await db.adminUser.count();
  if (admins === 0) {
    const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD;
    if (!email || !password) {
      console.warn("! No administrator exists. Set ADMIN_EMAIL and ADMIN_PASSWORD, or run `npm run admin:create`.");
    } else if (password.length < MIN_PASSWORD_LENGTH) {
      console.warn(`! ADMIN_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters. No administrator created.`);
    } else {
      await db.adminUser.create({
        data: { email, name: process.env.ADMIN_NAME?.trim() || "Administrator", passwordHash: await hashPassword(password), role: "ADMIN" },
      });
      console.log(`✓ Created administrator ${email}`);
    }
  } else {
    console.log("✓ Administrator present");
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
