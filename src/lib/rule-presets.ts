import { defaultRules, type Rule } from "./stages";
import { t } from "./i18n";

export type RulePresetId = "solo" | "small" | "full";

export interface RulePresetDefinition {
  id: RulePresetId;
  name: string;
  description: string;
  recommended: boolean;
  policy: { ownerCanApprove: boolean; oneManyRoles: boolean };
  rules: Rule[];
}

/** ทำคนเดียวและทีมเล็กต้องการผู้อนุมัติคนเดียวต่อขั้น จึงรวมบทบาทของขั้นเป็นกลุ่มเดียว ส่วนเต็มรูปแบบใช้กฎมาตรฐาน */
export const rulePreset = (id: RulePresetId): RulePresetDefinition => {
  const copy = () => defaultRules().map((rule) => ({ stage: rule.stage, requirements: rule.requirements.map((group) => [...group]) }));
  const one = () => copy().map((rule) => ({ stage: rule.stage, requirements: [[...new Set(rule.requirements.flat())]] }));
  if (id === "solo") return {
    id, name: t("ทำคนเดียว", "Solo"), description: t("คนเดียวอนุมัติงานของตัวเองได้", "A person may approve their own work"), recommended: false,
    policy: { ownerCanApprove: true, oneManyRoles: false }, rules: one(),
  };
  if (id === "small") return {
    id, name: t("ทีมเล็ก", "Small team"), description: t("ให้คนอื่นหนึ่งคนอนุมัติ เจ้าของงานอนุมัติไม่ได้", "One other person approves; the work owner cannot"), recommended: true,
    policy: { ownerCanApprove: false, oneManyRoles: false }, rules: one(),
  };
  return {
    id, name: t("เต็มรูปแบบ", "Full"), description: t("แต่ละขั้นใช้บทบาทของขั้น และบางขั้นต้องผ่านสองฝ่าย", "Each stage uses its own role; some stages need both sides"), recommended: false,
    policy: { ownerCanApprove: false, oneManyRoles: false }, rules: copy(),
  };
};

export const RULE_PRESET_IDS: readonly RulePresetId[] = ["solo", "small", "full"];
export const isRulePresetId = (value: unknown): value is RulePresetId => typeof value === "string" && RULE_PRESET_IDS.includes(value as RulePresetId);
export const rulePresetDefinitions = () => RULE_PRESET_IDS.map(rulePreset);

export function presetIsForbidden(id: RulePresetId, locks: { lockOwner: boolean; lockRoles: boolean }) {
  // มีผู้อนุมัติคนเดียวต่อขั้น การล็อกเรื่องหนึ่งคนหลายบทบาทจึงไม่กระทบ
  return id === "solo" && locks.lockOwner;
}
