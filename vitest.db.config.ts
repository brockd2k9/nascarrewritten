import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

/** Database integration tests: `npm run test:db`. Uses its own *_test database (see src/test/db-url.ts). */
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(new URL("./src/test/empty.ts", import.meta.url)),
    },
  },
  test: {
    include: ["src/**/*.dbtest.ts"],
    environment: "node",
    globalSetup: ["src/test/db-global.ts"],
    setupFiles: ["src/test/db-env.ts"],
    fileParallelism: false,
    testTimeout: 180_000,
    hookTimeout: 180_000,
  },
});
