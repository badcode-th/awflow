/** ชื่อขั้นภาษาไทยและผู้อนุมัติเริ่มต้น (มาจากตารางร่างในแผน) */
export const ROLES = ["PO", "BA", "UX", "Tech Lead", "QA"] as const;

/** แต่ละกลุ่มต้องผ่านอย่างน้อยหนึ่งบทบาทในกลุ่ม และต้องผ่านครบทุกกลุ่ม */
export type Requirement = string[];
export interface Rule { stage: string; requirements: Requirement[] }

const NAMES: Record<string, string> = {
  "workspace-scaffold": "เตรียมพื้นที่ทำงาน", "workspace-detection": "สำรวจโปรเจกต์", "state-init": "เริ่มบันทึกงาน",
  "intent-capture": "ขอบเขตงาน", "market-research": "สำรวจตลาด", feasibility: "ความเป็นไปได้",
  "scope-definition": "กำหนดขอบเขต", "team-formation": "จัดทีม", "rough-mockups": "ร่างหน้าจอ",
  "approval-handoff": "อนุมัติเริ่มงาน", "reverse-engineering": "ศึกษาโค้ดเดิม", "practices-discovery": "แนวปฏิบัติของทีม",
  "requirements-analysis": "วิเคราะห์ความต้องการ", "user-stories": "User stories", "refined-mockups": "ออกแบบหน้าจอ",
  "domain-design": "ออกแบบโดเมน", "units-generation": "แบ่งงานย่อย", "contract-design": "ออกแบบ API",
  "delivery-planning": "แผนส่งมอบ", "functional-design": "ออกแบบการทำงาน", "nfr-requirements": "ความต้องการด้านคุณภาพ",
  "nfr-design": "ออกแบบด้านคุณภาพ", "infrastructure-design": "ออกแบบระบบพื้นฐาน", "code-generation": "เขียนโค้ด",
  "build-and-test": "ทดสอบ", "ci-pipeline": "ตั้งค่า CI", "deployment-pipeline": "ตั้งค่าการติดตั้ง",
  "environment-provisioning": "เตรียมเซิร์ฟเวอร์", "deployment-execution": "ติดตั้งใช้งาน", "observability-setup": "ตั้งค่าการติดตาม",
  "incident-response": "แผนรับเหตุขัดข้อง", "performance-validation": "ทดสอบประสิทธิภาพ", "feedback-optimization": "ปรับจากผลตอบรับ",
};
export const stageName = (slug: string, fallback?: string) => NAMES[slug] ?? fallback ?? slug;
/** ชื่อเรื่องที่รออนุมัติ แยกแผนและ Unit ออกจากตัวขั้น */
/** ภาษาไทยติดกันได้ แต่ชื่ออังกฤษต้องเว้นวรรค */
export const join = (lead: string, name: string) => (/^[A-Za-z]/.test(name) ? `${lead} ${name}` : lead + name);
export const gateName = (g: { stage: string; kind: string; unit: string | null }) =>
  g.kind === "plan" ? `${join("แผน", stageName(g.stage))}${g.unit ? ` ${g.unit}` : ""}` : g.kind === "unit" ? `Unit ${g.unit ?? ""} ทำเสร็จแล้ว` : stageName(g.stage);
export const STAGE_SLUGS = Object.keys(NAMES).slice(3);

/** ขั้นที่ผลงานหลักคือไฟล์โค้ด ซึ่งไม่ได้ส่งขึ้นเว็บ */
export const CODE_STAGES = new Set(["code-generation", "build-and-test", "ci-pipeline", "deployment-pipeline"]);

const PO = [["PO"]], POBA = [["PO", "BA"]], UX = [["UX", "PO"]], TL = [["Tech Lead"]];
const DEFAULTS: Record<string, Requirement[]> = {
  "intent-capture": PO, "market-research": PO, feasibility: PO, "scope-definition": PO, "team-formation": PO, "approval-handoff": PO,
  "requirements-analysis": POBA, "user-stories": POBA, "rough-mockups": UX, "refined-mockups": UX,
  "functional-design": [["PO", "BA"], ["Tech Lead"]],
};
export function requirementsFor(stage: string, rules: Rule[]): Requirement[] {
  return rules.find((r) => r.stage === stage)?.requirements ?? DEFAULTS[stage] ?? TL;
}

/** Apply the organisation floor to a project's groups. Demo projects opt out. */
export function effectiveRequirements(stage: string, rules: Rule[], orgRules: Rule[] = [], demo = false): Requirement[] {
  const project = requirementsFor(stage, rules).map((group) => [...new Set(group)]);
  if (demo) return project;
  const org = orgRules.find((r) => r.stage === stage)?.requirements ?? [];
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
