import "server-only";
import type { WorkSnapshot } from "../../packages/connector/src/protocol";
import { isBuiltIn, stageName, STAGE_SLUGS, type Rule, type StageInfo } from "@/lib/stages";
import type { User } from "./auth";
import { json, sql, type Sql } from "./db";

export const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
export const MAX_STAGES = 200;
const short = (value: unknown, max: number) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);

/** จำขั้นที่ทีมเพิ่มเองของโปรเจกต์ ขั้นมาตรฐานรู้อยู่แล้ว และขั้นเตรียมระบบไม่มีการอนุมัติ */
export async function saveStages(q: Sql, projectId: string, stages: unknown) {
  if (!Array.isArray(stages)) return;
  const found = new Map<string, StageInfo>();
  for (const s of stages) {
    if (found.size >= MAX_STAGES) break;
    if (!s || typeof s !== "object" || typeof s.slug !== "string" || !SLUG.test(s.slug) || isBuiltIn(s.slug) || s.phase === "initialization") continue;
    found.set(s.slug, { slug: s.slug, name: short(s.name, 120) ?? stageName(s.slug), phase: short(s.phase, 40) });
  }
  if (!found.size) return;
  await q(`insert into project_stages (project_id,slug,name,phase) select $1,x.slug,x.name,x.phase from jsonb_to_recordset($2::jsonb) as x(slug text,name text,phase text) order by x.slug
    on conflict (project_id,slug) do update set name=excluded.name,phase=excluded.phase
    where (project_stages.name,project_stages.phase) is distinct from (excluded.name,excluded.phase)`, [projectId, json([...found.values()])]);
}

/** ตัวเชื่อมรุ่นเก่าไม่ส่งรายชื่อขั้นที่ติดตั้ง แต่ขั้นที่งานไปถึงแล้วอยู่ในงาน */
export const stagesInWorks = (works: WorkSnapshot[]) => works.flatMap((w) => (w.phases ?? []).flatMap((p) => (p.stages ?? []).map((s) => ({ slug: s.slug, name: s.name, phase: p.id }))));

/** ขั้นที่ทีมเพิ่มเองในโปรเจกต์เดียว หรือทุกโปรเจกต์เมื่อเป็น null */
export async function customStages(q: Sql, projectId: string | null): Promise<StageInfo[]> {
  return q<StageInfo>("select distinct on (slug) slug,name,phase from project_stages where $1::text is null or project_id=$1 order by slug,project_id", [projectId]);
}

/** ผู้ดูแลระบบตั้งกฎกลางได้ทุกโปรเจกต์จึงเห็นทุกขั้น คนอื่นเห็นเฉพาะโปรเจกต์ของตัวเอง */
export async function stagesFor(user: User): Promise<StageInfo[]> {
  if (user.is_admin || user.is_auditor) return customStages(sql, null);
  return sql<StageInfo>("select distinct on (s.slug) s.slug,s.name,s.phase from project_stages s join members m on m.project_id=s.project_id where m.user_id=$1 order by s.slug,s.project_id", [user.id]);
}

/** ขั้นที่ตั้งกฎได้ รวมขั้นในกฎที่บันทึกไว้แล้ว เพื่อให้แก้กฎอื่นต่อได้ */
export async function ruleStages(q: Sql, projectId: string | null, ...saved: Rule[][]): Promise<Set<string>> {
  return new Set([...STAGE_SLUGS, ...(await customStages(q, projectId)).map((s) => s.slug), ...saved.flat().map((r) => r.stage)]);
}
