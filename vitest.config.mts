import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Run in UTC so date-based lock rules behave the way they do on Vercel.
process.env.TZ = "UTC";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
