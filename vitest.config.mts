import path from "node:path";
import { defineConfig } from "vitest/config";

const at = (p: string) => path.join(import.meta.dirname, p);
export default defineConfig({
  resolve: { alias: { "@": at("src"), "server-only": at("tests/empty.ts") } },
  test: { include: ["tests/**/*.test.ts"], env: { AWFLOW_DATA_DIR: "memory://", DATABASE_URL: "" }, testTimeout: 20_000 },
});
