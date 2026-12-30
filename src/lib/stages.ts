import { t } from "@/lib/i18n";
/** ชื่อขั้นภาษาไทยและผู้อนุมัติเริ่มต้น (มาจากตารางร่างในแผน) */
export const ROLES = ["PO", "BA", "UX", "Tech Lead", "QA"] as const;

/** แต่ละกลุ่มต้องผ่านอย่างน้อยหนึ่งบทบาทในกลุ่ม และต้องผ่านครบทุกกลุ่ม */
export type Requirement = string[];
/** กฎเป็นประโยค ใส่วงเล็บเมื่อมีทั้ง "หรือ" และ "และ" จะได้ไม่ต้องเดาว่าคำไหนจับกับคำไหน */
export const sayRule = (groups: Requirement[]) => groups.map((g) => { const one = g.join(t(" หรือ ", " or ")); return groups.length > 1 && g.length > 1 ? `(${one})` : one; }).join(t(" และ ", " and "));
export interface Rule { stage: string; requirements: Requirement[] }
/** ขั้นที่ทีมเพิ่มเองในโปรเจกต์ */
export interface StageInfo { slug: string; name: string; phase: string | null; needs?: string[][] }
export type RoleRenames = Record<string, string>;

const NAMES: Record<string, string> = {
  "workspace-scaffold": t("เตรียมพื้นที่ทำงาน", "Prepare workspace"), "workspace-detection": t("สำรวจโปรเจกต์", "Look at the project"), "state-init": t("เริ่มบันทึกงาน", "Start the record"),
  "intent-capture": t("ขอบเขตงาน", "Scope of the work"), "market-research": t("สำรวจตลาด", "Market research"), feasibility: t("ความเป็นไปได้", "Feasibility"),
  "scope-definition": t("กำหนดขอบเขต", "Define scope"), "team-formation": t("จัดทีม", "Form the team"), "rough-mockups": t("ร่างหน้าจอ", "Rough mockups"),
  "approval-handoff": t("อนุมัติเริ่มงาน", "Approve to start"), "reverse-engineering": t("ศึกษาโค้ดเดิม", "Study existing code"), "practices-discovery": t("แนวปฏิบัติของทีม", "Team practices"),
  "requirements-analysis": t("วิเคราะห์ความต้องการ", "Requirements"), "user-stories": "User stories", "refined-mockups": t("ออกแบบหน้าจอ", "Refined mockups"),
  "domain-design": t("ออกแบบโดเมน", "Domain design"), "units-generation": t("แบ่งงานย่อย", "Split into Units"), "contract-design": t("ออกแบบ API", "API design"),
  "delivery-planning": t("แผนส่งมอบ", "Delivery plan"), "functional-design": t("ออกแบบการทำงาน", "Functional design"), "nfr-requirements": t("ความต้องการด้านคุณภาพ", "Quality requirements"),
  "nfr-design": t("ออกแบบด้านคุณภาพ", "Quality design"), "infrastructure-design": t("ออกแบบระบบพื้นฐาน", "Infrastructure design"), "code-generation": t("เขียนโค้ด", "Code generation"),
  "build-and-test": t("ทดสอบ", "Test"), "ci-pipeline": t("ตั้งค่า CI", "CI setup"), "deployment-pipeline": t("ตั้งค่าการติดตั้ง", "Deployment setup"),
  "environment-provisioning": t("เตรียมเซิร์ฟเวอร์", "Environment setup"), "deployment-execution": t("ติดตั้งใช้งาน", "Deployment"), "observability-setup": t("ตั้งค่าการติดตาม", "Monitoring setup"),
  "incident-response": t("แผนรับเหตุขัดข้อง", "Incident plan"), "performance-validation": t("ทดสอบประสิทธิภาพ", "Performance tests"), "feedback-optimization": t("ปรับจากผลตอบรับ", "Feedback"),
};
export const isBuiltIn = (slug: string) => Object.hasOwn(NAMES, slug);
/** "security-sign-off" เป็น "Security Sign Off" แบบเดียวกับที่ AI-DLC ตั้งชื่อขั้นที่ไม่ได้ระบุชื่อ */
const pretty = (slug: string) => slug.split(/[-_]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ") || slug;
export const stageName = (slug: string, fallback?: string) => (isBuiltIn(slug) ? NAMES[slug] : fallback ?? pretty(slug));
/** ชื่อเรื่องที่รออนุมัติ แยกแผนและ Unit ออกจากตัวขั้น */
/** ภาษาไทยติดกันได้ แต่ชื่ออังกฤษต้องเว้นวรรค */
export const join = (lead: string, name: string) => (/^[A-Za-z]/.test(name) ? `${lead} ${name}` : lead + name);
export const gateName = (g: { stage: string; kind: string; unit: string | null }) =>
  g.kind === "plan" ? `${join(t("แผน", "Plan for"), stageName(g.stage))}${g.unit ? ` ${g.unit}` : ""}` : g.kind === "unit" ? t(`Unit ${g.unit ?? ""} ทำเสร็จแล้ว`, `Unit ${g.unit ?? ""} is finished`) : stageName(g.stage);
export const STAGE_SLUGS = Object.keys(NAMES).slice(3);
/** ช่วงงานตามลำดับของ AI-DLC แต่ละช่วงเริ่มที่ขั้นนี้ */
const STARTS = [["Ideation", "intent-capture"], ["Inception", "reverse-engineering"], ["Construction", "functional-design"], ["Operation", "deployment-pipeline"]] as const;
export const PHASES = STARTS.map(([name, first], i) => [name, STAGE_SLUGS.slice(STAGE_SLUGS.indexOf(first), i + 1 < STARTS.length ? STAGE_SLUGS.indexOf(STARTS[i + 1][1]) : undefined)] as const);

/** ขั้นมาตรฐานตามด้วยขั้นที่ทีมเพิ่มเอง */
export const allStages = (extra: StageInfo[]) => [...STAGE_SLUGS.map((slug) => ({ slug, name: stageName(slug) })), ...extra.filter((s) => !isBuiltIn(s.slug)).map(({ slug, name }) => ({ slug, name }))];
export function groupStages(extra: StageInfo[]): [name: string, stages: { slug: string; name: string }[]][] {
  const all = allStages(extra), mine = all.slice(STAGE_SLUGS.length);
  const phaseOf = new Map(extra.map((s) => [s.slug, PHASES.find(([name]) => name.toLowerCase() === s.phase?.toLowerCase())?.[0]]));
  const groups = PHASES.map(([name, slugs]): [string, { slug: string; name: string }[]] => [name, [...all.filter((s) => slugs.includes(s.slug)), ...mine.filter((s) => phaseOf.get(s.slug) === name)]]);
  const other = mine.filter((s) => !phaseOf.get(s.slug));
  return other.length ? [...groups, [t("อื่น ๆ", "Other"), other]] : groups;
}

/** ขั้นที่ผลงานหลักคือไฟล์โค้ด ซึ่งไม่ได้ส่งขึ้นเว็บ */
export const CODE_STAGES = new Set(["code-generation", "build-and-test", "ci-pipeline", "deployment-pipeline"]);

const PO = [["PO"]], POBA = [["PO", "BA"]], UX = [["UX", "PO"]], TL = [["Tech Lead"]];
const DEFAULTS: Record<string, Requirement[]> = {
  "intent-capture": PO, "market-research": PO, feasibility: PO, "scope-definition": PO, "team-formation": PO, "approval-handoff": PO,
  "requirements-analysis": POBA, "user-stories": POBA, "rough-mockups": UX, "refined-mockups": UX,
  "functional-design": [["PO", "BA"], ["Tech Lead"]],
};
export const defaultRules = (renames: RoleRenames = {}): Rule[] => Object.entries({ ...DEFAULTS, "*": TL }).map(([stage, requirements]) => ({ stage, requirements: renameRequirements(requirements, renames) }));
export const resolveRole = (role: string, renames: RoleRenames = {}) => {
  let current = role; const seen = new Set<string>();
  while (Object.hasOwn(renames, current) && !seen.has(current)) { seen.add(current); current = renames[current]; }
  return current;
};
const rename = resolveRole;
const renameRequirements = (groups: Requirement[], renames: RoleRenames) => groups.map((group) => group.map((role) => rename(role, renames)));

export function requirementsFor(stage: string, rules: Rule[], renames: RoleRenames = {}): Requirement[] {
  return renameRequirements(rules.find((r) => r.stage === stage)?.requirements ?? (Object.hasOwn(DEFAULTS, stage) ? DEFAULTS[stage] : TL), renames);
}

/** Apply the organisation floor to a project's groups. Demo projects opt out. */
export function effectiveRequirements(stage: string, rules: Rule[], orgRules: Rule[] = [], demo = false, renames: RoleRenames = {}): Requirement[] {
  const project = requirementsFor(stage, rules, renames).map((group) => [...new Set(group)]);
  if (demo) return project;
  const org = renameRequirements(orgRules.find((r) => r.stage === stage)?.requirements ?? [], renames);
  const result = project.map((group) => [...group]);
  for (const group of org) {
    const orgSet = new Set(group);
    const implied = result.some((candidate) => candidate.every((role) => orgSet.has(role)));
    if (implied) continue;
    const superset = result.findIndex((candidate) => orgSet.size < candidate.length && group.every((role) => candidate.includes(role)));
    if (superset >= 0) result[superset] = [...group];
    else if (!result.some((candidate) => candidate.length === group.length && candidate.every((role) => orgSet.has(role)))) result.push([...group]);
  }
  return result;
}

/** แผนที่จบแค่เอกสารของ PM กับ BA */
export const SHORT_PLAN = ["intent-capture", "scope-definition", "requirements-analysis", "user-stories"];
/** ขั้นมาตรฐาน ใช้เมื่อตัวเชื่อมยังไม่เคยส่งรายชื่อขั้นที่ติดตั้ง */
export const standardStages = (): StageInfo[] => PHASES.flatMap(([phase, slugs]) => slugs.map((slug) => ({ slug, name: stageName(slug), phase: phase.toLowerCase() })));
/** ขั้นที่เปิดอยู่แต่ขั้นที่ทำเอกสารให้ถูกปิดหมด */
export const starved = (stage: StageInfo, on: ReadonlySet<string>) => (on.has(stage.slug) ? (stage.needs ?? []).filter((group) => group.length && !group.some((s) => on.has(s))) : []);
/** ตัวเชื่อมใส่เฉพาะขั้นที่ติดตั้งจริง จึงเทียบเฉพาะขั้นเหล่านั้น */
export const samePlan = (on: string[], used: string[] | null, stages: StageInfo[]) => !!used && stages.every((s) => on.includes(s.slug) === used.includes(s.slug));
