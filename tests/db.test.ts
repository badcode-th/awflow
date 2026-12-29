import { expect, test } from "vitest";
import { sql } from "@/server/db";

test("hot reloads an old global Db by applying schema through sql", async () => {
  const globals = globalThis as typeof globalThis & { __awflowDb?: Promise<unknown>; __awflowSchema?: string; __awflowMigration?: Promise<void> };
  const saved = { db: globals.__awflowDb, schema: globals.__awflowSchema, migration: globals.__awflowMigration };
  const calls: string[] = [];
  const oldDb = {
    sql: async (text: string) => { calls.push(text); return []; },
    tx: async () => undefined,
  };
  globals.__awflowDb = Promise.resolve(oldDb);
  globals.__awflowSchema = undefined;
  globals.__awflowMigration = undefined;
  try {
    await sql("select 1");
    expect(calls.some((x) => x.startsWith("create table if not exists users"))).toBe(true);
    expect(calls.some((x) => x.startsWith("create trigger audit_log_immutable"))).toBe(true);
  } finally {
    globals.__awflowDb = saved.db;
    globals.__awflowSchema = saved.schema;
    globals.__awflowMigration = saved.migration;
  }
});
