import path from "node:path";
import { defineConfig } from "vitest/config";

// ตั้ง AWFLOW_TEST_DATABASE_URL เพื่อรันชุดเดียวกันกับ PostgreSQL จริง ส่วน db.test.ts ทดสอบ PGlite โดยตรง
const pg = Boolean(process.env.AWFLOW_TEST_DATABASE_URL);
const at = (p: string) => path.join(import.meta.dirname, p);
export default defineConfig({
  resolve: { alias: { "@": at("src"), "server-only": at("tests/empty.ts") } },
  test: {
    include: ["tests/**/*.test.ts"], exclude: pg ? ["tests/db.test.ts"] : [], setupFiles: pg ? ["tests/pg-setup.ts"] : [],
    env: { AWFLOW_DATA_DIR: "memory://", DATABASE_URL: "" }, testTimeout: 20_000,
  },
});
