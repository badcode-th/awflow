"use client";
import type { AccountItem } from "@/lib/types";
import { t } from "@/lib/i18n";

export type Kind = "member" | "admin" | "auditor";
export const kindOf = (u: Pick<AccountItem, "isAdmin" | "isAuditor">): Kind => (u.isAdmin ? "admin" : u.isAuditor ? "auditor" : "member");
const KINDS: readonly (readonly [Kind, string, string])[] = [
  ["member", t("ผู้ใช้", "User"), t("เห็นเฉพาะโปรเจกต์ที่ถูกเพิ่ม", "Sees only the projects they are added to")],
  ["admin", t("ผู้ดูแลระบบ", "System admin"), t("จัดการบัญชีและเพิ่มโปรเจกต์ได้", "Can manage accounts and add projects")],
  ["auditor", t("ผู้ตรวจสอบ", "Auditor"), t("ดูได้ทุกโปรเจกต์และบันทึกตรวจสอบ แต่กดอะไรไม่ได้", "Sees every project and the audit log, but cannot change anything")],
];
/** ชนิดบัญชี เลือกได้อย่างเดียว ผู้ตรวจสอบจึงอนุมัติหรือดูแลระบบไม่ได้ */
export function KindField({ value, disabled }: { value: Kind; disabled?: boolean }) {
  return (
    <fieldset disabled={disabled}><legend className="mb-1 font-medium">{t("ชนิดบัญชี", "Account type")}</legend>
      {KINDS.map(([k, name, sub]) => <label key={k} className="flex min-h-11 items-start gap-2 py-1.5"><input type="radio" name="kind" value={k} defaultChecked={k === value} className="mt-0.5 size-5 shrink-0 accent-foreground" /><span>{name}<span className="block text-[15px] text-muted-foreground">{sub}</span></span></label>)}
    </fieldset>
  );
}
