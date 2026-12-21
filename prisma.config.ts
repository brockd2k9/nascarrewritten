import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  // Read without env(), which throws when the variable is missing: client
  // generation (postinstall, CI and hosting builds) needs no database.
  // Commands that connect (migrate, db seed) still fail clearly without it.
  datasource: {
    url: process.env.DATABASE_URL ?? "",
  },
});
