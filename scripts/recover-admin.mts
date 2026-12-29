import { createHash, randomBytes, scrypt } from "node:crypto";
import { promisify } from "node:util";
import path from "node:path";

const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const hashPassword = async (password: string) => { const salt = randomBytes(16); return `${salt.toString("hex")}:${(await scryptAsync(password, salt, 64)).toString("hex")}`; };
const sorted = (value: unknown): unknown => Array.isArray(value) ? value.map(sorted) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, sorted(v)])) : value;

type Sql = <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;
type Db = { sql: Sql; close: () => Promise<void>; tx: <T>(fn: (q: Sql) => Promise<T>) => Promise<T> };

async function open(): Promise<Db> {
  if (process.env.DATABASE_URL) {
    const pg = await import("pg");
    const pool = new pg.default.Pool({ connectionString: process.env.DATABASE_URL });
    return {
      sql: async (text, params) => (await pool.query(text, params)).rows as never,
      close: () => pool.end(),
      tx: async (fn) => { const c = await pool.connect(); try { await c.query("begin"); const result = await fn(async (text, params) => (await c.query(text, params)).rows as never); await c.query("commit"); return result; } catch (error) { await c.query("rollback"); throw error; } finally { c.release(); } },
    };
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const lite = await PGlite.create(process.env.AWFLOW_DATA_DIR ?? path.join(process.cwd(), ".data", "db"));
  return { sql: async (text, params) => (await lite.query(text, params)).rows as never, close: () => lite.close(), tx: (fn) => lite.transaction((t) => fn(async (text, params) => (await t.query(text, params)).rows as never)) as never };
}

const username = process.argv[2]?.trim().toLowerCase();
const clearNetworks = process.argv.includes("--clear-networks");
if (!username || username.startsWith("--")) { console.error("Usage: npm run recover-admin -- <username> [--clear-networks]"); process.exit(2); }
// Two programs writing to the built-in database at once can damage it, and there is no reliable lock to check.
if (!process.env.DATABASE_URL && !process.argv.includes("--web-is-stopped")) { console.error("Built-in database: stop awflow first, then run this again and add --web-is-stopped"); process.exit(2); }
const db = await open();
try {
  const [person] = await db.sql<{ id: string; name: string }>("select id,name from users where username=$1", [username]);
  if (!person) { console.log("Account not found"); process.exitCode = 1; }
  else {
    const temporary = randomBytes(18).toString("base64url");
    const passwordHash = await hashPassword(temporary);
    await db.tx(async (q) => {
      await q("select pg_advisory_xact_lock($1)", [738424]);
      await q("select id from projects order by id for update");
      await q("select id from users where id=$1 for update", [person.id]);
      await q("update users set is_admin=true,is_auditor=false,expires_on=null,disabled_at=null,password_hash=$2,totp_enabled=false,totp_secret=null,totp_pending_secret=null,totp_last_step=null,totp_recovery_codes='[]'::jsonb where id=$1", [person.id, passwordHash]);
      const sessions = await q("delete from sessions where user_id=$1 returning token_hash", [person.id]);
      await q("delete from known_devices where user_id=$1", [person.id]);
      const [settings] = await q<{ audit_chain_start_id: number | null; audit_chain_head_id: number | null; audit_chain_head_hash: string | null }>("select audit_chain_start_id,audit_chain_head_id,audit_chain_head_hash from org_settings where id=true for update");
      if (clearNetworks) await q("update org_settings set allowed_networks='[]'::jsonb where id=true");
      await q("select pg_advisory_xact_lock($1)", [738423]);
      const [next] = await q<{ id: number }>("select nextval('audit_log_id_seq')::int as id");
      const at = new Date().toISOString(), detail = sorted({ sessions: sessions.length, totpReset: true, networksCleared: clearNetworks }) as Record<string, unknown>;
      const row = { id: next.id, at, actor_id: null, actor_name: "คำสั่งบนเครื่อง", topic: "account", action: "account_recovered", target: person.name, project_id: null, project_name: null, ip: null, detail };
      const canonical = JSON.stringify(sorted(row));
      const prevHash = settings?.audit_chain_head_hash ?? null, hash = sha256(`${prevHash ?? ""}${canonical}`);
      await q(`insert into audit_log (id,at,actor_id,actor_name,topic,action,target,project_id,project_name,ip,detail,prev_hash,hash)
        overriding system value values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, [row.id, row.at, row.actor_id, row.actor_name, row.topic, row.action, row.target, row.project_id, row.project_name, row.ip, JSON.stringify(detail), prevHash, hash]);
      await q("update org_settings set audit_chain_start_id=coalesce(audit_chain_start_id,$1),audit_chain_head_id=$1,audit_chain_head_hash=$2 where id=true", [row.id, hash]);
    });
    console.log(`Temporary password for ${username}: ${temporary}`);
  }
} finally { await db.close(); }
