import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    // Tests share one real database, so run the files one after another.
    fileParallelism: false,
    testTimeout: 15000,
  },
});
