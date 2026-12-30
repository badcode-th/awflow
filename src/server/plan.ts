import "server-only";
import { samePlan, standardStages, stageName, type StageInfo } from "@/lib/stages";
import type { ProjectPlan } from "@/lib/types";
import { audit } from "./audit";
import type { User } from "./auth";
import { json, tx, type Sql } from "./db";
import { HttpError } from "./http";
import { MAX_STAGES, SLUG } from "./stages";

type Saved = { on: string[]; at: string; by: string };
const slugs = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((s): s is string => typeof s === "string" && SLUG.test(s)))].slice(0, MAX_STAGES) : []);

/** ขั้นที่ติดตั้งจริงและแผนที่เครื่องใช้อยู่ ตัวเชื่อมรุ่นเก่าไม่ส่งแผน */
export async function saveInstalled(q: Sql, projectId: string, machineId: string, stages: unknown, plan: unknown) {
  const found = new Map<string, StageInfo>();
  for (const s of Array.isArray(stages) ? stages : []) {
    if (found.size >= MAX_STAGES) break;
    if (!s || typeof s !== "object" || typeof s.slug !== "string" || !SLUG.test(s.slug) || s.phase === "initialization") continue;
    const needs = (Array.isArray(s.needs) ? s.needs.slice(0, 50) : []).map(slugs).filter((g: string[]) => g.length);
    found.set(s.slug, { slug: s.slug, name: typeof s.name === "string" && s.name.trim() ? s.name.trim().slice(0, 120) : stageName(s.slug), phase: typeof s.phase === "string" ? s.phase.slice(0, 40) : null, ...(needs.length ? { needs } : {}) });
  }
  if (found.size) await q("update projects set installed_stages=$2::jsonb where id=$1 and installed_stages is distinct from $2::jsonb", [projectId, json([...found.values()])]);
  const used = Array.isArray(plan) ? json(slugs(plan)) : null;
  await q("update machines set plan=$2::jsonb where id=$1 and plan is distinct from $2::jsonb", [machineId, used]);
}

const known = (installed: StageInfo[] | null, custom: StageInfo[]): StageInfo[] =>
  installed ?? [...standardStages(), ...custom];

export function planView(p: { plan: Saved | null; installed_stages: StageInfo[] | null }, custom: StageInfo[], machines: { id: string; name: string; plan: string[] | null }[]): ProjectPlan {
  const stages = known(p.installed_stages, custom), on = p.plan?.on ?? null;
  return { on, at: p.plan?.at ?? null, by: p.plan?.by ?? null, stages, machines: machines.map((m) => ({ id: m.id, name: m.name, current: !!on && samePlan(on, m.plan, stages) })) };
}

export async function savePlan(user: User, projectId: string, value: unknown) {
  return tx(async (q) => {
    const [p] = await q<{ name: string; plan: Saved | null; installed_stages: StageInfo[] | null }>("select name,plan,installed_stages from projects where id=$1 for update", [projectId]);
    if (!p) throw new HttpError(404, "ไม่พบโปรเจกต์นี้");
    const [actor] = await q("select 1 from members m join users u on u.id=m.user_id where m.project_id=$1 and m.user_id=$2 and m.is_admin and u.disabled_at is null", [projectId, user.id]);
    if (!actor) throw new HttpError(403, "เฉพาะผู้ดูแลโปรเจกต์เท่านั้น");
    const custom = await q<StageInfo>("select slug,name,phase from project_stages where project_id=$1", [projectId]);
    const all = known(p.installed_stages, custom).map((s) => s.slug), on = slugs(value);
    if (!Array.isArray(value) || on.length !== value.length || !on.every((s) => all.includes(s))) throw new HttpError(400, "มีขั้นที่โปรเจกต์นี้ไม่รู้จัก โหลดหน้าใหม่แล้วลองอีกครั้ง");
    if (!on.length) throw new HttpError(400, "ต้องเปิดอย่างน้อยหนึ่งขั้น");
    const next = all.filter((s) => on.includes(s)), before = p.plan?.on ?? null;
    if (json(before) === json(next)) return { ok: true };
    await q("update projects set plan=$2 where id=$1", [projectId, json({ on: next, at: new Date().toISOString(), by: user.name })]);
    await audit(q, { action: "plan_saved", topic: "rule", actorId: user.id, actorName: user.name, target: null, projectId, projectName: p.name, detail: { before: { stages: before }, after: { stages: next } } });
    return { ok: true };
  });
}
