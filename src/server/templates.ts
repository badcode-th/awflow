import "server-only";
import type { DocTemplate } from "@/lib/types";
import { sha256, type User } from "./auth";
import { audit } from "./audit";
import { sql, tx, type Sql } from "./db";
import { HttpError } from "./http";

const NAME = /^[a-z0-9][a-z0-9-]{0,79}$/;
const MAX_BODY = 100_000;
const MAX_TEMPLATES = 100;

export function templateName(value: unknown): string {
  if (typeof value !== "string" || !NAME.test(value) || /-(?:questions|timestamp)$/.test(value)) throw new HttpError(400, "ใช้ตัวเล็กภาษาอังกฤษ ตัวเลข และขีดกลาง ชื่อที่ลงท้ายด้วย -questions หรือ -timestamp ใช้ไม่ได้");
  return value;
}

export function templateBody(value: unknown): string {
  if (typeof value !== "string") throw new HttpError(400, "เนื้อหาแม่แบบไม่ถูกต้อง");
  const body = value.replaceAll("\r\n", "\n");
  if (body.length > MAX_BODY || body.includes("\0")) throw new HttpError(400, "เนื้อหาแม่แบบไม่ถูกต้อง");
  if (!body.split("\n").some((line) => /^## \s*\S/.test(line))) throw new HttpError(400, "ต้องมีอย่างน้อยหนึ่งบรรทัดที่ขึ้นต้นด้วย ## ตามด้วยชื่อหัวข้อ");
  return body;
}

const iso = (value: Date | string) => new Date(value).toISOString();
type TemplateRow = { name: string; body: string; updated_at: Date | string; updated_by_name: string };
const view = (row: TemplateRow): DocTemplate => ({ name: row.name, body: row.body, updatedAt: iso(row.updated_at), updatedBy: row.updated_by_name });

export async function listTemplates(q: Sql = sql): Promise<DocTemplate[]> {
  const rows = await q<TemplateRow>("select name,body,updated_at,updated_by_name from doc_templates order by name");
  return rows.map(view);
}

export async function connectorTemplates(q: Sql = sql): Promise<{ name: string; body: string }[]> {
  return q<{ name: string; body: string }>("select name,body from doc_templates order by name");
}

const systemAdmin = async (q: Sql, user: User) => {
  const [actor] = await q<{ name: string; is_admin: boolean; is_auditor: boolean; disabled_at: Date | null }>("select name,is_admin,is_auditor,disabled_at from users where id=$1 for update", [user.id]);
  if (!actor || actor.disabled_at || !actor.is_admin || actor.is_auditor) throw new HttpError(403, "เฉพาะผู้ดูแลระบบเท่านั้น");
  return actor;
};

export async function saveTemplate(user: User, name: string, body: string) {
  return tx(async (q) => {
    await q("select pg_advisory_xact_lock($1)", [738425]);
    const actor = await systemAdmin(q, user);
    const [existing] = await q<{ name: string }>("select name from doc_templates where name=$1 for update", [name]);
    if (!existing) {
      const [count] = await q<{ n: number }>("select count(*)::int as n from doc_templates");
      if ((count?.n ?? 0) >= MAX_TEMPLATES) throw new HttpError(409, "แม่แบบมีได้ไม่เกิน 100 รายการ");
    }
    await q(`insert into doc_templates (name,body,updated_at,updated_by_name) values ($1,$2,now(),$3)
      on conflict (name) do update set body=excluded.body,updated_at=excluded.updated_at,updated_by_name=excluded.updated_by_name`, [name, body, actor.name]);
    await audit(q, { action: "template_saved", topic: "rule", actorId: user.id, actorName: actor.name, target: name, detail: { size: body.length, sha256: sha256(body) } });
    return { ok: true };
  });
}

export async function deleteTemplate(user: User, name: string) {
  return tx(async (q) => {
    await q("select pg_advisory_xact_lock($1)", [738425]);
    const actor = await systemAdmin(q, user);
    const [deleted] = await q<{ name: string; body: string }>("delete from doc_templates where name=$1 returning name,body", [name]);
    if (!deleted) throw new HttpError(404, "ไม่พบแม่แบบนี้");
    await audit(q, { action: "template_deleted", topic: "rule", actorId: user.id, actorName: actor.name, target: name, detail: { size: deleted.body.length, sha256: sha256(deleted.body) } });
    return { ok: true };
  });
}
