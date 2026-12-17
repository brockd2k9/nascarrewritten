import { testDatabaseUrl } from "./db-url";

// Runs before any test module is imported, so src/lib/db.ts connects to the test database.
process.env.DATABASE_URL = testDatabaseUrl();
