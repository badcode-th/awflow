import { expect, test } from "vitest";
import { sql } from "@/server/db";

test("hot reloads an old global Db by applying schema through sql", async () => {
  const globals = globalThis as typeof globalThis & { __awflowDb?: Promise<unknown>; __awflowSchemaDone?: string; __awflowMigration?: Promise<void> };
  const saved = { db: globals.__awflowDb, schema: globals.__awflowSchemaDone, migration: globals.__awflowMigration };
  const calls: string[] = [];
  const oldDb = {
    sql: async (text: string) => { calls.push(text); return []; },
    tx: async () => undefined,
  };
  globals.__awflowDb = Promise.resolve(oldDb);
  globals.__awflowSchemaDone = undefined;
  globals.__awflowMigration = undefined;
  try {
    await sql("select 1");
    expect(calls.some((x) => x.startsWith("create table if not exists users"))).toBe(true);
    expect(calls.some((x) => x.startsWith("create trigger audit_log_immutable"))).toBe(true);
  } finally {
    globals.__awflowDb = saved.db;
    globals.__awflowSchemaDone = saved.schema;
    globals.__awflowMigration = saved.migration;
  }
});
test("a kept connection from older code gets the new tables, not its own old list", async () => {
  const globals = globalThis as typeof globalThis & { __awflowDb?: Promise<unknown>; __awflowSchemaDone?: string; __awflowMigration?: Promise<void> };
  const saved = { db: globals.__awflowDb, schema: globals.__awflowSchemaDone, migration: globals.__awflowMigration };
  const calls: string[] = [];
  let ran: readonly string[] = [];
  const stale = async () => { throw new Error("ran the old schema"); };
  try {
    for (const old of [{ sql: async (x: string) => { calls.push(x); return []; }, migrate: stale }, { sql: async () => [], run: async (x: readonly string[]) => { ran = x; } }]) {
      globals.__awflowDb = Promise.resolve(old); globals.__awflowSchemaDone = "older"; globals.__awflowMigration = undefined;
      await sql("select 1");
    }
    for (const list of [calls, ran]) expect(list.some((x) => x.startsWith("create table if not exists wiki_docs"))).toBe(true);
  } finally {
    globals.__awflowDb = saved.db; globals.__awflowSchemaDone = saved.schema; globals.__awflowMigration = saved.migration;
  }
});
