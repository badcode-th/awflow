import "server-only";
import type { Rule } from "@/lib/stages";
import type { RuleSet } from "@/lib/types";
import { isRulePresetId, presetIsForbidden, rulePreset } from "@/lib/rule-presets";
import { audit } from "./audit";
import { newId, type User } from "./auth";
import { roleSettings } from "./roles";
import { ruleStages } from "./stages";
import { sql, tx, type Sql } from "./db";
import { HttpError, text } from "./http";

const iso = (value: Date | string) => new Date(value).toISOString();
type Row = { id: string; name: string; rules: Rule[]; built_in: string | null; created_at: Date | string; updated_at: Date | string };
type Locks = { lockOwner: boolean; lockRoles: boolean };
const view = (row: Row, locks?: Locks): RuleSet => {
  const preset = isRulePresetId(row.built_in) ? rulePreset(row.built_in) : null;
  return {
    id: row.id,
    name: preset?.name ?? row.name,
    rules: row.rules,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    ...(preset ? {
      builtIn: true,
      description: preset.description,
      recommended: preset.recommended,
      forbidden: locks ? presetIsForbidden(preset.id, locks) : false,
      policy: preset.policy,
    } : {}),
  };
};

export function unknownRuleRoles(rules: unknown[], roles: Set<string>) {
  return [...new Set(rules.flatMap((rule) => rule && typeof rule === "object" && Array.isArray((rule as Rule).requirements)
    ? (rule as Rule).requirements.flatMap((group) => Array.isArray(group) ? group.filter((role): role is string => typeof role === "string" && !roles.has(role)) : []) : []))];
}

export function validateRuleSetRules(value: unknown, roles: Set<string>, stages: Set<string>) {
  const structurallyValid = Array.isArray(value) && value.every((rule) => Boolean(rule && typeof rule === "object" && typeof (rule as Rule).stage === "string" && Array.isArray((rule as Rule).requirements) && (rule as Rule).requirements.length > 0 && (rule as Rule).requirements.every((group) => Array.isArray(group) && group.length > 0 && group.every((role) => typeof role === "string"))));
  if (!structurallyValid) throw new HttpError(400, "ชุดกฎไม่ถูกต้อง");
  const missing = (value as Rule[]).filter((rule) => !stages.has(rule.stage)).map((rule) => rule.stage);
  if (missing.length) throw new HttpError(400, `ไม่รู้จักขั้น: ${missing.join(", ")}`);
  const unknown = unknownRuleRoles(value as unknown[], roles);
  if (unknown.length) throw new HttpError(400, `ไม่รู้จักบทบาท: ${unknown.join(", ")}`);
  return value as Rule[];
}

export async function listRuleSets() {
  const [rows, settings] = await Promise.all([
    sql<Row>("select id,name,rules,built_in,created_at,updated_at from rule_sets order by case built_in when 'solo' then 0 when 'small' then 1 when 'full' then 2 else 3 end,lower(name),id"),
    sql<{ lock_owner: boolean; lock_roles: boolean }>("select coalesce(lock_owner,false) as lock_owner,coalesce(lock_roles,false) as lock_roles from org_settings where id=true"),
  ]);
  const locks = { lockOwner: settings[0]?.lock_owner ?? false, lockRoles: settings[0]?.lock_roles ?? false };
  return rows.map((row) => view(row, locks));
}

async function adminCheck(q: Sql, actor: User) {
  await q("select pg_advisory_xact_lock($1)", [738424]);
  const [user] = await q<{ is_admin: boolean; is_auditor: boolean; disabled_at: Date | null }>("select is_admin,is_auditor,disabled_at from users where id=$1 for update", [actor.id]);
  if (!user || user.disabled_at || !user.is_admin || user.is_auditor) throw new HttpError(403, "เฉพาะผู้ดูแลระบบเท่านั้น");
  return user;
}

export async function createRuleSet(actor: User, nameValue: unknown, rulesValue: unknown, action: "rule_set_created" | "rule_set_imported" = "rule_set_created") {
  const name = text(nameValue, "ชื่อชุดกฎ", 80), id = newId();
  return tx(async (q) => {
    await adminCheck(q, actor);
    const settings = await roleSettings(q);
    const rules = validateRuleSetRules(rulesValue, new Set(settings.roles), await ruleStages(q, null));
    const rows = await q("insert into rule_sets (id,name,rules) values ($1,$2,$3) on conflict do nothing returning id", [id, name, JSON.stringify(rules)]);
    if (!rows.length) throw new HttpError(409, "ชื่อชุดกฎนี้มีอยู่แล้ว");
    await audit(q, { action, topic: "rule", actorId: actor.id, actorName: actor.name, target: name, detail: { rules } });
    const [row] = await q<Row>("select id,name,rules,built_in,created_at,updated_at from rule_sets where id=$1", [id]);
    return view(row);
  });
}

export async function updateRuleSet(actor: User, id: string, input: Record<string, unknown>) {
  return tx(async (q) => {
    await adminCheck(q, actor);
    const [before] = await q<Row>("select id,name,rules,built_in,created_at,updated_at from rule_sets where id=$1 for update", [id]);
    if (!before) throw new HttpError(404, "ไม่พบชุดกฎนี้");
    if (isRulePresetId(before.built_in)) throw new HttpError(403, "ชุดกฎสำเร็จรูปแก้ไม่ได้");
    const settings = await roleSettings(q), name = input.name === undefined ? before.name : text(input.name, "ชื่อชุดกฎ", 80);
    const rules = input.rules === undefined ? before.rules : validateRuleSetRules(input.rules, new Set(settings.roles), await ruleStages(q, null, before.rules));
    if (name === before.name && JSON.stringify(rules) === JSON.stringify(before.rules)) return view(before);
    const rows = await q("update rule_sets set name=$2,rules=$3,updated_at=now() where id=$1 and not exists (select 1 from rule_sets other where lower(other.name)=lower($2) and other.id<>$1) returning id", [id, name, JSON.stringify(rules)]);
    if (!rows.length) throw new HttpError(409, "ชื่อชุดกฎนี้มีอยู่แล้ว");
    await audit(q, { action: "rule_set_updated", topic: "rule", actorId: actor.id, actorName: actor.name, target: name, detail: { before: { name: before.name, rules: before.rules }, after: { name, rules } } });
    const [after] = await q<Row>("select id,name,rules,built_in,created_at,updated_at from rule_sets where id=$1", [id]);
    return view(after);
  });
}

export async function deleteRuleSet(actor: User, id: string) {
  return tx(async (q) => {
    await adminCheck(q, actor);
    const [row] = await q<{ name: string; built_in: string | null }>("select name,built_in from rule_sets where id=$1 for update", [id]);
    if (!row) throw new HttpError(404, "ไม่พบชุดกฎนี้");
    if (isRulePresetId(row.built_in)) throw new HttpError(403, "ชุดกฎสำเร็จรูปแก้ไม่ได้");
    await q("delete from rule_sets where id=$1", [id]);
    await audit(q, { action: "rule_set_deleted", topic: "rule", actorId: actor.id, actorName: actor.name, target: row.name, detail: {} });
    return { ok: true };
  });
}

export async function getRuleSet(id: string) {
  const [row] = await sql<Row>("select id,name,rules,built_in,created_at,updated_at from rule_sets where id=$1", [id]);
  if (!row) throw new HttpError(404, "ไม่พบชุดกฎนี้");
  return view(row);
}
