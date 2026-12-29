import "server-only";
import { createHash } from "node:crypto";
import { requestIp } from "./http";
import type { AuditAction, AuditTopic } from "@/lib/types";
import { auditTransaction, json, registerAuditFlusher, tx, type Sql } from "./db";

export interface AuditEntry {
  action: AuditAction;
  topic: AuditTopic;
  actorId?: string | null;
  actorName?: string | null;
  target?: string | null;
  projectId?: string | null;
  projectName?: string | null;
  detail?: Record<string, unknown>;
}

type StoredAudit = {
  id: number; at: string; actor_id: string | null; actor_name: string; topic: string; action: string;
  target: string | null; project_id: string | null; project_name: string | null; ip: string | null;
  detail: Record<string, unknown>; prev_hash: string | null; hash: string;
};

const sorted = (value: unknown): unknown => Array.isArray(value) ? value.map(sorted)
  : value && typeof value === "object" ? Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, sorted(v)]))
  : value;
const canonical = (row: Omit<StoredAudit, "prev_hash" | "hash">) => JSON.stringify(sorted({
  id: row.id, at: new Date(row.at).toISOString(), actor_id: row.actor_id, actor_name: row.actor_name,
  topic: row.topic, action: row.action, target: row.target, project_id: row.project_id,
  project_name: row.project_name, ip: row.ip, detail: row.detail,
}));
const digest = (previous: string | null, row: Omit<StoredAudit, "prev_hash" | "hash">) => createHash("sha256").update(`${previous ?? ""}${canonical(row)}`).digest("hex");
const output = (row: StoredAudit) => ({ log: "awflow.audit", ...row });

async function flush(q: Sql, entries: AuditEntry[]): Promise<unknown[]> {
  if (!entries.length) return [];
  const [settings] = await q<{ audit_chain_start_id: number | null; audit_chain_start_hash: string | null; audit_chain_head_id: number | null; audit_chain_head_hash: string | null }>(
    "select audit_chain_start_id,audit_chain_start_hash,audit_chain_head_id,audit_chain_head_hash from org_settings where id=true for update");
  await q("select pg_advisory_xact_lock($1)", [738423]);
  let previous = settings?.audit_chain_head_hash ?? null;
  let headId = settings?.audit_chain_head_id ?? null;
  let startId = settings?.audit_chain_start_id ?? null;
  const rows: StoredAudit[] = [];
  for (const entry of entries) {
    const [next] = await q<{ id: number }>("select nextval('audit_log_id_seq')::int as id");
    const row: Omit<StoredAudit, "prev_hash" | "hash"> = {
      id: next.id, at: new Date().toISOString(), actor_id: entry.actorId ?? null,
      actor_name: entry.actorName ?? "ไม่รู้จัก", topic: entry.topic, action: entry.action,
      target: entry.target ?? null, project_id: entry.projectId ?? null, project_name: entry.projectName ?? null,
      ip: requestIp.getStore() ?? null, detail: sorted(entry.detail ?? {}) as Record<string, unknown>,
    };
    const prevHash = previous, hash = digest(prevHash, row);
    await q(`insert into audit_log (id,at,actor_id,actor_name,topic,action,target,project_id,project_name,ip,detail,prev_hash,hash)
      overriding system value values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [row.id, row.at, row.actor_id, row.actor_name, row.topic, row.action, row.target, row.project_id, row.project_name, row.ip, json(row.detail), prevHash, hash]);
    startId ??= row.id;
    headId = row.id;
    previous = hash;
    rows.push({ ...row, prev_hash: prevHash, hash });
  }
  await q("update org_settings set audit_chain_start_id=coalesce(audit_chain_start_id,$1),audit_chain_head_id=$2,audit_chain_head_hash=$3 where id=true", [startId, headId, previous]);
  return rows.map(output);
}

export async function audit(q: Sql, entry: AuditEntry) {
  const context = auditTransaction.getStore();
  if (context?.q === q) context.entries.push({ ...entry, detail: entry.detail ?? {} });
  else await flush(q, [entry]);
}

registerAuditFlusher(async (q, entries) => flush(q, entries as AuditEntry[]));

export async function retainAudit(q: Sql, actor: { id: string; name: string }) {
  const [settings] = await q<{ audit_keep_days: number | null; audit_retention_checked_at: Date | string | null }>("select audit_keep_days,audit_retention_checked_at from org_settings where id=true for update");
  if (settings?.audit_keep_days === null || settings?.audit_keep_days === undefined) return 0;
  if (settings.audit_retention_checked_at && new Date(settings.audit_retention_checked_at).getTime() > Date.now() - 86_400_000) return 0;
  await q("select pg_advisory_xact_lock($1)", [738423]);
  await q("update org_settings set audit_retention_checked_at=now() where id=true");
  // ลบเฉพาะช่วงต้นที่ต่อกัน เวลาของสองเซิร์ฟเวอร์อาจเหลื่อมกัน และโซ่ต้องไม่มีรูตรงกลาง
  const [kept] = await q<{ id: number | null }>("select min(id)::int as id from audit_log where at >= now() - ($1::int * interval '1 day')", [settings.audit_keep_days]);
  const [old] = await q<{ n: number; last: number | null }>("select count(*)::int as n,max(id)::int as last from audit_log where $1::int is null or id < $1::int", [kept?.id ?? null]);
  if (!old?.n) return 0;
  const [last] = await q<{ hash: string | null }>("select hash from audit_log where id=$1", [old.last]);
  await q("select set_config('awflow.audit_retention','on',true)");
  await q("delete from audit_log where id <= $1", [old.last]);
  await q("select set_config('awflow.audit_retention','off',true)");
  // รายการก่อนมีโซ่ไม่มี hash ลบแล้วจุดเริ่มของโซ่ยังเป็นที่เดิม
  if (last?.hash) {
    if (kept?.id) await q("update org_settings set audit_chain_start_id=$1,audit_chain_start_hash=$2 where id=true", [kept.id, last.hash]);
    else await q("update org_settings set audit_chain_start_id=null,audit_chain_start_hash=$1,audit_chain_head_id=null where id=true", [last.hash]);
  }
  await audit(q, { action: "audit_retention", topic: "rule", actorId: actor.id, actorName: actor.name, target: "ประวัติการตรวจสอบ", detail: { removed: old.n, keepDays: settings.audit_keep_days } });
  return old.n;
}

/** ล็อกหัวโซ่ไว้ระหว่างตรวจ ไม่อย่างนั้นรายการที่เพิ่งเพิ่มจะดูเหมือนถูกแก้ */
export const verifyAudit = () => tx(async (query) => {
  const [settings] = await query<{ audit_chain_start_id: number | null; audit_chain_start_hash: string | null; audit_chain_head_id: number | null; audit_chain_head_hash: string | null }>("select audit_chain_start_id,audit_chain_start_hash,audit_chain_head_id,audit_chain_head_hash from org_settings where id=true for share");
  const firstHash = await query<{ id: number }>("select id from audit_log where hash is not null order by id limit 1");
  if (!settings?.audit_chain_start_id) return { ok: !firstHash.length, checked: 0, from: null, brokenAt: firstHash[0]?.id ?? null, head: null };
  let checked = 0, cursor = settings.audit_chain_start_id - 1, previous: string | null = settings.audit_chain_start_hash ?? null, lastId: number | null = null, head: string | null = null, brokenAt: number | null = null;
  for (;;) {
    const rows = await query<StoredAudit>(`select id,at,actor_id,actor_name,topic,action,target,project_id,project_name,ip,detail,prev_hash,hash
      from audit_log where id >= $1 and id > $2 order by id limit 1000`, [settings.audit_chain_start_id, cursor]);
    if (!rows.length) break;
    for (const row of rows) {
      checked++; cursor = row.id; lastId = row.id; head = row.hash;
      if (row.prev_hash !== previous || row.hash === null || row.hash !== digest(previous, row)) { brokenAt = row.id; break; }
      previous = row.hash;
    }
    if (brokenAt !== null || rows.length < 1000) break;
  }
  if (brokenAt === null && (lastId !== settings.audit_chain_head_id || head !== settings.audit_chain_head_hash)) brokenAt = settings.audit_chain_head_id ?? lastId;
  return { ok: brokenAt === null, checked, from: settings.audit_chain_start_id, brokenAt, head };
});
