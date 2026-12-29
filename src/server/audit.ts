import "server-only";
import { requestIp } from "./http";
import type { AuditAction, AuditTopic } from "@/lib/types";
import { json, type Sql } from "./db";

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

export async function audit(q: Sql, entry: AuditEntry) {
  await q(`insert into audit_log (actor_id,actor_name,topic,action,target,project_id,project_name,ip,detail)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [
    entry.actorId ?? null, entry.actorName ?? "ไม่รู้จัก", entry.topic, entry.action,
    entry.target ?? null, entry.projectId ?? null, entry.projectName ?? null, requestIp.getStore() ?? null, json(entry.detail ?? {}),
  ]);
}
