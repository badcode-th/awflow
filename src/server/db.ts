import "server-only";
import { mkdirSync } from "node:fs";
import path from "node:path";

/** คำสั่ง SQL แยกทีละคำสั่งเพื่อให้ PostgreSQL และ PGlite ใช้ชุดเดียวกันได้ */
const SCHEMA = [
  `create table if not exists users (
    id text primary key, username text not null unique, name text not null,
    password_hash text not null, is_admin boolean not null default false,
    disabled_at timestamptz, last_seen_at timestamptz,
    created_at timestamptz not null default now())`,
  `create table if not exists sessions (
    token_hash text primary key, user_id text not null references users(id) on delete cascade,
    expires_at timestamptz not null)`,
  `create table if not exists known_devices (
    token_hash text primary key, user_id text not null references users(id) on delete cascade,
    created_at timestamptz not null default now(), last_used_at timestamptz not null default now())`,
  `create table if not exists login_attempts (
    bucket text primary key, n int not null, until timestamptz not null)`,
  `create table if not exists projects (
    id text primary key, name text not null, demo boolean not null default false,
    rules jsonb not null default '[]', owner_can_approve boolean not null default false,
    one_many_roles boolean not null default false, created_at timestamptz not null default now())`,
  `create table if not exists members (
    project_id text not null references projects(id) on delete cascade,
    user_id text not null references users(id) on delete cascade,
    is_admin boolean not null default false, roles jsonb not null default '[]',
    primary key (project_id, user_id))`,
  `create table if not exists machines (
    id text primary key, project_id text not null references projects(id) on delete cascade,
    name text not null, token_hash text not null unique, agent text not null default 'Claude Code',
    aidlc_version text, created_by text references users(id), owner_id text references users(id),
    created_at timestamptz not null default now(), last_seen_at timestamptz, revoked_at timestamptz)`,
  `create table if not exists pair_codes (
    code_hash text primary key, project_id text not null references projects(id) on delete cascade,
    created_by text not null references users(id), owner_id text references users(id),
    expires_at timestamptz not null, used_at timestamptz)`,
  `create table if not exists works (
    id text primary key, project_id text not null references projects(id) on delete cascade,
    machine_id text references machines(id), session_machine_id text references machines(id),
    space text not null, dir text not null, data jsonb not null,
    last_activity timestamptz, updated_at timestamptz not null default now(),
    unique (project_id, space, dir))`,
  `create table if not exists doc_versions (
    work_id text not null references works(id) on delete cascade, path text not null, sha text not null,
    body text not null, created_at timestamptz not null default now(), primary key (work_id, path, sha))`,
  `create table if not exists gates (
    id text primary key, work_id text not null references works(id) on delete cascade,
    stage text not null, gate_key text not null, kind text not null default 'stage', unit text, context text,
    round int not null, version int not null,
    digest text not null, docs jsonb not null, requirements jsonb not null,
    opened_at timestamptz not null, closed_at timestamptz, outcome text,
    unique (work_id, stage, gate_key))`,
  `create table if not exists decisions (
    id text primary key, serial int generated always as identity, gate_id text not null references gates(id) on delete cascade,
    user_id text not null references users(id), user_name text not null, kind text not null check (kind in ('approve','change')),
    roles jsonb not null, note text, digest text not null, version int not null,
    voided_at timestamptz, created_at timestamptz not null default now())`,
  `create table if not exists deliveries (
    id text primary key, gate_id text not null references gates(id) on delete cascade,
    decision_id text not null references decisions(id), kind text not null, digest text not null, message text not null,
    status text not null default 'queued', error text, attempts int not null default 0,
    created_at timestamptz not null default now(), sent_at timestamptz, confirmed_at timestamptz)`,
  `create unique index if not exists one_live_delivery on deliveries(gate_id) where status in ('queued','sent','failed','confirmed')`,
  `create table if not exists questions (
    id text primary key, work_id text not null references works(id) on delete cascade,
    question_key text not null, type text not null, stage text, unit text, digest text not null,
    context text, items jsonb not null, version int not null, asked_at timestamptz not null,
    closed_at timestamptz, outcome text, unique (work_id, question_key))`,
  `create table if not exists answers (
    id text primary key, serial int generated always as identity, question_id text not null references questions(id) on delete cascade,
    user_id text not null references users(id), user_name text not null, digest text not null,
    items jsonb not null, message text not null, status text not null default 'queued', error text,
    attempts int not null default 0, created_at timestamptz not null default now(), sent_at timestamptz,
    confirmed_at timestamptz, voided_at timestamptz)`,
  `create unique index if not exists one_live_answer on answers(question_id) where status in ('queued','sent','failed','confirmed')`,
  `create table if not exists connector_events (
    id text primary key, work_id text not null references works(id) on delete cascade,
    machine_id text references machines(id), stage text, kind text not null, body text not null, at timestamptz not null)`,
  `create table if not exists audit_log (
    id int generated always as identity primary key, at timestamptz not null default now(),
    actor_id text, actor_name text not null, topic text not null, action text not null, target text,
    project_id text, project_name text, ip text, detail jsonb not null default '{}'::jsonb)`,
  `alter table users add column if not exists disabled_at timestamptz`,
  `alter table users add column if not exists last_seen_at timestamptz`,
  `alter table machines add column if not exists owner_id text references users(id)`,
  `update machines set owner_id=created_by where owner_id is null`,
  `alter table pair_codes add column if not exists owner_id text references users(id)`,
  `update pair_codes set owner_id=created_by where owner_id is null`,
  `alter table projects add column if not exists owner_can_approve boolean not null default false`,
  `alter table projects add column if not exists one_many_roles boolean not null default false`,
  `alter table decisions add column if not exists voided_at timestamptz`,
  `alter table gates add column if not exists kind text not null default 'stage'`,
  `alter table gates add column if not exists unit text`,
  `alter table gates add column if not exists context text`,
  `alter table gates drop constraint if exists gates_work_id_stage_gate_key_key`,
  `create unique index if not exists gates_work_stage_kind_unit_key on gates (work_id,stage,kind,coalesce(unit,''),gate_key)`,
  `alter table audit_log add column if not exists ip text`,
  `create index if not exists audit_log_newest on audit_log (id desc)`,
  `create or replace function reject_audit_log_mutation() returns trigger language plpgsql as $$ begin raise exception 'audit_log is append-only'; end $$`,
  `drop trigger if exists audit_log_immutable on audit_log`,
  `create trigger audit_log_immutable before update or delete on audit_log for each row execute function reject_audit_log_mutation()`,
] as const;
const SCHEMA_TEXT = SCHEMA.join("\n");

export interface Sql {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  <T = any>(text: string, params?: unknown[]): Promise<T[]>;
}
interface Db {
  sql: Sql;
  tx<T>(fn: (sql: Sql) => Promise<T>): Promise<T>;
  migrate?: () => Promise<void>;
}

async function open(): Promise<Db> {
  if (process.env.DATABASE_URL) {
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    return {
      sql: async (text, params) => (await pool.query(text, params)).rows,
      async tx(fn) {
        const c = await pool.connect();
        try {
          await c.query("begin");
          const out = await fn(async (text, params) => (await c.query(text, params)).rows);
          await c.query("commit");
          return out;
        } catch (e) {
          await c.query("rollback");
          throw e;
        } finally {
          c.release();
        }
      },
      async migrate() {
        const c = await pool.connect();
        try {
          await c.query("select pg_advisory_lock($1)", [738421]);
          for (const statement of SCHEMA) await c.query(statement);
        } finally {
          try { await c.query("select pg_advisory_unlock($1)", [738421]); } finally { c.release(); }
        }
      },
    };
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const dir = process.env.AWFLOW_DATA_DIR ?? path.join(process.cwd(), ".data", "db");
  if (dir !== "memory://") mkdirSync(dir, { recursive: true });
  const lite = await PGlite.create(dir);
  return {
    sql: async (text, params) => (await lite.query(text, params)).rows as never,
    tx: (fn) => lite.transaction((t) => fn(async (text, params) => (await t.query(text, params)).rows as never)) as never,
    async migrate() {
      for (const statement of SCHEMA) await lite.query(statement);
    },
  };
}

// dev server โหลดโมดูลซ้ำเมื่อแก้โค้ด จึงใช้ connection เดิมและ migrate เมื่อข้อความ schema เปลี่ยน
const g = globalThis as {
  __awflowDb?: Promise<Db>;
  __awflowSchema?: string;
  __awflowMigration?: Promise<void>;
};
async function getDb() {
  const database = (g.__awflowDb ??= open().catch((e) => { g.__awflowDb = undefined; throw e; }));
  const db = await database;
  if (g.__awflowSchema !== SCHEMA_TEXT) {
    g.__awflowMigration ??= (db.migrate ? db.migrate() : (async () => { for (const statement of SCHEMA) await db.sql(statement); })())
      .then(() => { g.__awflowSchema = SCHEMA_TEXT; }).finally(() => { g.__awflowMigration = undefined; });
    await g.__awflowMigration;
  }
  return db;
}

export const sql: Sql = async (text, params) => (await getDb()).sql(text, params);
export const tx = async <T,>(fn: (sql: Sql) => Promise<T>) => (await getDb()).tx(fn);
export const json = (v: unknown) => JSON.stringify(v);
