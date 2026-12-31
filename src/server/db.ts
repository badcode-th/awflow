import "server-only";
import { mkdirSync } from "node:fs";
import { AsyncLocalStorage } from "node:async_hooks";
import path from "node:path";
import { rulePreset } from "@/lib/rule-presets";

/** คำสั่ง SQL แยกทีละคำสั่งเพื่อให้ PostgreSQL และ PGlite ใช้ชุดเดียวกันได้ */
const SCHEMA = [
  `create table if not exists users (
    id text primary key, username text not null unique, name text not null,
    password_hash text not null, is_admin boolean not null default false,
    is_auditor boolean not null default false, expires_on date,
    disabled_at timestamptz, last_seen_at timestamptz,
    created_at timestamptz not null default now())`,
  `create table if not exists sessions (
    token_hash text primary key, user_id text not null references users(id) on delete cascade,
    expires_at timestamptz not null, last_seen_at timestamptz not null default now())`,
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
  `create table if not exists project_invites (
    id text primary key, project_id text not null references projects(id) on delete cascade,
    inviter_id text not null references users(id) on delete restrict, invited_name text not null,
    roles jsonb not null default '[]', token_hash text not null unique,
    created_at timestamptz not null default now(), expires_at timestamptz not null,
    revoked_at timestamptz, used_at timestamptz, accepted_user_id text references users(id) on delete set null)`,
  `create index if not exists project_invites_pending on project_invites(project_id,expires_at) where revoked_at is null and used_at is null`,
  `create table if not exists machines (
    id text primary key, project_id text not null references projects(id) on delete cascade,
    name text not null, token_hash text not null unique, agent text not null default 'Claude Code',
    aidlc_version text, created_by text references users(id), owner_id text references users(id),
    accepts text not null default 'all' check (accepts in ('all','choices','ask')),
    created_at timestamptz not null default now(), last_seen_at timestamptz, revoked_at timestamptz)`,
  `create table if not exists pair_codes (
    code_hash text primary key, project_id text not null references projects(id) on delete cascade,
    created_by text not null references users(id), owner_id text references users(id),
    expires_at timestamptz not null, used_at timestamptz)`,
  `create table if not exists works (
    id text primary key, project_id text not null references projects(id) on delete cascade,
    machine_id text references machines(id), session_machine_id text references machines(id),
    space text not null, dir text not null, data jsonb not null,
    responsible_id text references users(id),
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
    behalf_of text, behalf_id text references users(id),
    voided_at timestamptz, created_at timestamptz not null default now())`,
  `create table if not exists deliveries (
    id text primary key, gate_id text not null references gates(id) on delete cascade,
    decision_id text not null references decisions(id), kind text not null, digest text not null, message text not null,
    status text not null default 'queued', error text, attempts int not null default 0,
    created_at timestamptz not null default now(), sent_at timestamptz, confirmed_at timestamptz)`,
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
    confirmed_at timestamptz, voided_at timestamptz, behalf_of text, behalf_id text references users(id))`,
  `create table if not exists delegations (
    id text primary key, project_id text not null references projects(id) on delete cascade,
    from_id text not null references users(id) on delete cascade, to_id text not null references users(id) on delete cascade,
    starts_at timestamptz not null, ends_at timestamptz not null, ended_at timestamptz,
    created_at timestamptz not null default now())`,
  `create index if not exists delegations_active on delegations(project_id,from_id,to_id,starts_at,ends_at)`,
  `create table if not exists org_settings (
    id boolean primary key default true check (id), rules jsonb not null default '[]',
    roles jsonb not null default '["PO","BA","UX","Tech Lead","QA"]',
    role_renames jsonb not null default '{}',
    lock_owner boolean not null default false, lock_roles boolean not null default false,
    idle_minutes int, confirm_password boolean not null default false, idle_started_at timestamptz,
    audit_chain_start_id int, audit_chain_head_id int, audit_chain_head_hash text,
    expiry_checked_at timestamptz)`,
  `insert into org_settings (id) values (true) on conflict (id) do nothing`,
  `create table if not exists notifications (
    id text primary key, user_id text not null references users(id) on delete cascade,
    kind text not null, ref text not null, title text not null, body text not null, href text not null,
    created_at timestamptz not null default now(), read_at timestamptz,
    unique (user_id,kind,ref))`,
  `create index if not exists notifications_user_newest on notifications(user_id,created_at desc)`,
  `create table if not exists webhooks (
    id text primary key, project_id text not null references projects(id) on delete cascade,
    url text not null, secret text not null, events jsonb not null default '[]', enabled boolean not null default true,
    last_at timestamptz, last_error text, created_at timestamptz not null default now())`,
  `create unique index if not exists webhooks_project_url on webhooks(project_id,url)`,
  `create table if not exists webhook_jobs (
    id text primary key, webhook_id text not null references webhooks(id) on delete cascade,
    event text not null, payload jsonb not null, status text not null default 'queued',
    attempts int not null default 0, next_at timestamptz not null default now(),
    last_error text, claimed_at timestamptz, created_at timestamptz not null default now())`,
  `create index if not exists webhook_jobs_ready on webhook_jobs(status,next_at,created_at)`,
  `create table if not exists connector_events (
    id text primary key, work_id text not null references works(id) on delete cascade,
    machine_id text references machines(id), stage text, kind text not null, body text not null, at timestamptz not null)`,
  `create table if not exists wiki_docs (
    project_id text not null references projects(id) on delete cascade, machine_id text not null,
    path text not null, sha text not null, title text not null, body text, mtime timestamptz not null,
    updated_at timestamptz not null default now(), primary key (project_id,machine_id,path))`,
  `create table if not exists wiki_manifests (
    project_id text not null references projects(id) on delete cascade, machine_id text not null,
    skipped int not null default 0, updated_at timestamptz not null default now(),
    primary key (project_id,machine_id))`,
  `create table if not exists audit_log (
    id int generated always as identity primary key, at timestamptz not null default now(),
    actor_id text, actor_name text not null, topic text not null, action text not null, target text,
    project_id text, project_name text, ip text, detail jsonb not null default '{}'::jsonb,
    prev_hash text, hash text)`,
  `create table if not exists question_forwards (
    id text primary key, question_id text not null references questions(id) on delete cascade,
    question_version int not null, from_id text not null references users(id), from_name text not null,
    to_id text not null references users(id), to_name text not null, note text, created_at timestamptz not null default now(),
    unique (question_id,question_version,to_id))`,
  `alter table users add column if not exists disabled_at timestamptz`,
  `alter table users add column if not exists last_seen_at timestamptz`,
  `alter table users add column if not exists is_auditor boolean not null default false`,
  `alter table users add column if not exists expires_on date`,
  `alter table sessions add column if not exists last_seen_at timestamptz not null default now()`,
  `alter table works add column if not exists responsible_id text references users(id)`,
  `alter table machines add column if not exists owner_id text references users(id)`,
  `alter table machines add column if not exists accepts text not null default 'all'`,
  `alter table machines drop constraint if exists machines_accepts_check`,
  `alter table machines add constraint machines_accepts_check check (accepts in ('all','choices','ask'))`,
  `update machines set owner_id=created_by where owner_id is null`,
  `alter table pair_codes add column if not exists owner_id text references users(id)`,
  `update pair_codes set owner_id=created_by where owner_id is null`,
  `alter table projects add column if not exists owner_can_approve boolean not null default false`,
  `alter table projects add column if not exists one_many_roles boolean not null default false`,
  `alter table decisions add column if not exists voided_at timestamptz`,
  `alter table decisions add column if not exists behalf_of text`,
  `alter table decisions add column if not exists behalf_id text references users(id)`,
  `alter table answers add column if not exists behalf_of text`,
  `alter table answers add column if not exists behalf_id text references users(id)`,
  `alter table deliveries add column if not exists allowed_by text`,
  `alter table answers add column if not exists allowed_by text`,
  `alter table deliveries add column if not exists chat_open boolean not null default false`,
  `alter table deliveries add column if not exists behind int not null default 0`,
  `alter table projects add column if not exists intake_hash text unique`,
  `alter table projects add column if not exists autofix boolean not null default false`,
  `create table if not exists issues (
    id text primary key, project_id text not null references projects(id) on delete cascade,
    fingerprint text not null, title text not null, detail text not null default '', source text not null default '',
    status text not null default 'new' check (status in ('new','accepted','closed','dismissed')),
    count int not null default 1, first_at timestamptz not null default now(), last_at timestamptz not null default now(),
    handled_by text, handled_at timestamptz, unique (project_id, fingerprint))`,
  `alter table issues add column if not exists auto_at timestamptz`,
  `alter table issues add column if not exists auto_note text`,
  `alter table answers add column if not exists behind int not null default 0`,
  `alter table answers add column if not exists chat_open boolean not null default false`,
  `alter table deliveries add column if not exists send_now boolean not null default false`,
  `alter table answers add column if not exists send_now boolean not null default false`,
  `create unique index if not exists one_live_delivery_v2 on deliveries(gate_id) where status in ('held','queued','sent','failed','confirmed')`,
  `drop index if exists one_live_delivery`,
  `create unique index if not exists one_live_answer_v2 on answers(question_id) where status in ('held','queued','sent','failed','confirmed')`,
  `drop index if exists one_live_answer`,
  `alter table gates add column if not exists kind text not null default 'stage'`,
  `alter table gates add column if not exists unit text`,
  `alter table gates add column if not exists context text`,
  `alter table gates drop constraint if exists gates_work_id_stage_gate_key_key`,
  `create unique index if not exists gates_work_stage_kind_unit_key on gates (work_id,stage,kind,coalesce(unit,''),gate_key)`,
  `alter table audit_log add column if not exists ip text`,
  `alter table audit_log add column if not exists prev_hash text`,
  `alter table audit_log add column if not exists hash text`,
  `alter table org_settings add column if not exists idle_minutes int`,
  `alter table org_settings add column if not exists confirm_password boolean not null default false`,
  `alter table org_settings add column if not exists idle_started_at timestamptz`,
  `alter table org_settings add column if not exists audit_chain_start_id int`,
  `alter table org_settings add column if not exists audit_chain_head_id int`,
  `alter table org_settings add column if not exists audit_chain_head_hash text`,
  `alter table org_settings add column if not exists expiry_checked_at timestamptz`,
  `alter table org_settings add column if not exists require_totp boolean not null default false`,
  `alter table org_settings add column if not exists allowed_networks jsonb not null default '[]'`,
  `alter table org_settings add column if not exists audit_keep_days int`,
  `alter table org_settings add column if not exists audit_retention_checked_at timestamptz`,
  `alter table org_settings add column if not exists audit_chain_start_hash text`,
  `alter table users add column if not exists totp_enabled boolean not null default false`,
  `alter table users add column if not exists totp_secret text`,
  `alter table users add column if not exists totp_pending_secret text`,
  `alter table users add column if not exists totp_last_step bigint`,
  `alter table users add column if not exists totp_recovery_codes jsonb not null default '[]'`,
  `create table if not exists question_forwards (
    id text primary key, question_id text not null references questions(id) on delete cascade,
    question_version int not null default 1, from_id text not null references users(id), from_name text not null,
    to_id text not null references users(id), to_name text not null, note text, created_at timestamptz not null default now(),
    unique (question_id,question_version,to_id))`,
  `alter table org_settings add column if not exists roles jsonb not null default '["PO","BA","UX","Tech Lead","QA"]'`,
  `alter table org_settings add column if not exists role_renames jsonb not null default '{}'`,
  `create table if not exists doc_comments (
    id text primary key, gate_id text not null references gates(id) on delete cascade,
    path text not null, sha text not null, block int not null, quote text not null,
    user_id text not null references users(id), user_name text not null, body text not null,
    created_at timestamptz not null default now(), sent_at timestamptz, deleted_at timestamptz)`,
  `create index if not exists doc_comments_gate on doc_comments(gate_id,created_at)`,
  `create index if not exists decisions_newest on decisions (serial desc)`,
  `create index if not exists audit_log_newest on audit_log (id desc)`,
  `create or replace function reject_audit_log_mutation() returns trigger language plpgsql as $$ begin if tg_op = 'DELETE' and current_setting('awflow.audit_retention', true) = 'on' then return old; end if; raise exception 'audit_log is append-only'; end $$`,
  `drop trigger if exists audit_log_immutable on audit_log`,
  `create trigger audit_log_immutable before update or delete on audit_log for each row execute function reject_audit_log_mutation()`,
  `alter table users add column if not exists email text`,
  `alter table users add column if not exists email_on boolean not null default true`,
  `alter table users add column if not exists mail_test_at timestamptz`,
  `create table if not exists mail_queue (
    id text primary key, notification_id text unique references notifications(id) on delete cascade,
    user_id text not null references users(id) on delete cascade, to_email text not null,
    subject text not null, body text not null, status text not null default 'queued',
    attempts int not null default 0, next_at timestamptz not null default now(),
    last_error text, claimed_at timestamptz, created_at timestamptz not null default now())`,
  `create index if not exists mail_queue_ready on mail_queue(status,next_at,created_at)`,
  `create table if not exists project_stages (
    project_id text not null references projects(id) on delete cascade, slug text not null,
    name text not null, phase text, primary key (project_id,slug))`,
  `create table if not exists project_files (
    project_id text not null references projects(id) on delete cascade, path text not null,
    sha text not null, type text not null, bytes bytea not null, created_at timestamptz not null default now(),
    primary key (project_id,path))`,
  `create index if not exists project_files_sha on project_files(project_id,sha)`,
  `create table if not exists api_tokens (
    id text primary key, name text not null, token_hash text not null unique,
    created_by text not null references users(id), created_at timestamptz not null default now(),
    last_used_at timestamptz, expires_on date, revoked_at timestamptz, project_ids jsonb)`,
  `create index if not exists api_tokens_created_by on api_tokens(created_by)`,
  `create table if not exists api_token_rate_limits (
    token_id text primary key references api_tokens(id) on delete cascade,
    window_start timestamptz not null, request_count int not null default 0)`,
  `create table if not exists rule_sets (
    id text primary key, name text not null, rules jsonb not null, built_in text,
    created_at timestamptz not null default now(), updated_at timestamptz not null default now())`,
  `alter table rule_sets add column if not exists built_in text`,
  `create unique index if not exists rule_sets_name_lower on rule_sets (lower(name))`,
  `insert into rule_sets (id,name,rules,built_in) values
    ('solo','__awflow_builtin_solo__','${JSON.stringify(rulePreset("solo").rules)}','solo'),
    ('small','__awflow_builtin_small__','${JSON.stringify(rulePreset("small").rules)}','small'),
    ('full','__awflow_builtin_full__','${JSON.stringify(rulePreset("full").rules)}','full')
    on conflict do nothing`,
  `create table if not exists doc_templates (
    name text primary key, body text not null, updated_at timestamptz not null default now(), updated_by_name text not null)`,
  `alter table machines add column if not exists connector_build text`,
  `alter table projects add column if not exists installed_stages jsonb`,
  `alter table projects add column if not exists plan jsonb`,
  `alter table machines add column if not exists plan jsonb`,
  `alter table pair_codes add column if not exists machine_id text`,
  `alter table machines add column if not exists repos jsonb`,
  `alter table projects add column if not exists context_repos jsonb not null default '[]'`,
  // เตือนเรื่องค้างครั้งเดียวต่อรอบ
  `alter table gates add column if not exists reminded_at timestamptz`,
  `alter table gates add column if not exists escalated_at timestamptz`,
  `alter table questions add column if not exists reminded_at timestamptz`,
  `alter table questions add column if not exists escalated_at timestamptz`,
  `alter table works add column if not exists other_session_machine_id text references machines(id) on delete set null`,
] as const;
const SCHEMA_TEXT = SCHEMA.join("\n");

export interface Sql {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  <T = any>(text: string, params?: unknown[]): Promise<T[]>;
}
export interface AuditTransactionContext { q: Sql; entries: unknown[]; rows: unknown[] }
export const auditTransaction = new AsyncLocalStorage<AuditTransactionContext>();
let auditFlusher: ((q: Sql, entries: unknown[]) => Promise<unknown[]>) | undefined;
export const registerAuditFlusher = (flusher: (q: Sql, entries: unknown[]) => Promise<unknown[]>) => { auditFlusher = flusher; };
interface Db {
  sql: Sql;
  tx<T>(fn: (sql: Sql) => Promise<T>): Promise<T>;
  run?: (statements: readonly string[]) => Promise<void>;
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
      async run(statements) {
        const c = await pool.connect();
        try {
          await c.query("select pg_advisory_lock($1)", [738421]);
          for (const statement of statements) await c.query(statement);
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
    async run(statements) {
      for (const statement of statements) await lite.query(statement);
    },
  };
}

// dev server โหลดโมดูลซ้ำเมื่อแก้โค้ด จึงใช้ connection เดิมและ migrate เมื่อข้อความ schema เปลี่ยน
// ต้องส่ง SCHEMA เข้าไปทุกครั้ง เพราะ connection เดิมจำโค้ดชุดเก่าไว้
const g = globalThis as {
  __awflowDb?: Promise<Db>;
  __awflowSchemaDone?: string;
  __awflowMigration?: Promise<void>;
};
async function getDb() {
  const database = (g.__awflowDb ??= open().catch((e) => { g.__awflowDb = undefined; throw e; }));
  const db = await database;
  if (g.__awflowSchemaDone !== SCHEMA_TEXT) {
    g.__awflowMigration ??= (db.run ? db.run(SCHEMA) : (async () => { for (const statement of SCHEMA) await db.sql(statement); })())
      .then(() => { g.__awflowSchemaDone = SCHEMA_TEXT; }).finally(() => { g.__awflowMigration = undefined; });
    await g.__awflowMigration;
  }
  return db;
}

export const sql: Sql = async (text, params) => (await getDb()).sql(text, params);
export const tx = async <T,>(fn: (sql: Sql) => Promise<T>) => {
  const committed: unknown[] = [];
  const result = await (await getDb()).tx(async (q) => {
    const context: AuditTransactionContext = { q, entries: [], rows: [] };
    const out = await auditTransaction.run(context, () => fn(q));
    if (context.entries.length && auditFlusher) context.rows.push(...await auditFlusher(q, context.entries));
    committed.push(...context.rows);
    return out;
  });
  if (process.env.AWFLOW_AUDIT_STDOUT === "1") for (const row of committed) console.log(JSON.stringify(row));
  return result;
};
export const json = (v: unknown) => JSON.stringify(v);
