import { msg } from "@/lib/messages";
import { stageName, type Requirement } from "./stages";
import type { AuditAction, AuditItem, AuditTopic } from "./types";
import { t } from "@/lib/i18n";

export const TOPICS: [AuditTopic, string][] = [["issue", t("ปัญหาจากระบบ", "Problems")], ["login", t("เข้าสู่ระบบ", "Sign in")], ["account", t("บัญชี", "Accounts")], ["member", t("คนในโปรเจกต์", "People")], ["rule", t("กฎการอนุมัติ", "Approval rules")], ["machine", t("เครื่อง", "Machines")], ["role", t("บทบาท", "Roles")], ["webhook", t("ที่แจ้งเตือน", "Webhooks")], ["work", t("งาน", "Work")], ["token", t("รหัส API", "API tokens")]];

const TITLE: Record<AuditAction, (t: string) => string> = {
  autofix_on: (who) => t(`เปิดแก้ bug อัตโนมัติของ ${who}`, `Turned on automatic bug fixing for ${who}`), autofix_off: (who) => t(`ปิดแก้ bug อัตโนมัติของ ${who}`, `Turned off automatic bug fixing for ${who}`),
  intake_created: (who) => t(`สร้างรหัสรับปัญหาของ ${who}`, `Created a problem intake key for ${who}`), intake_revoked: (who) => t(`ปิดการรับปัญหาของ ${who}`, `Turned off problem intake for ${who}`), issue_triaged: (who) => t(`คัดกรองปัญหา ${who}`, `Triaged problem ${who}`),
  login: () => t("เข้าสู่ระบบ", "Sign in"), login_failed: () => t("ใส่รหัสผ่านผิด", "Wrong password"), logout: () => t("ออกจากระบบ", "Sign out"),
  account_created: (who) => t(`สร้างบัญชี ${who}`, `Created account ${who}`), account_updated: (who) => t(`แก้บัญชี ${who}`, `Edited account ${who}`), account_disabled: (who) => t(`ปิดบัญชี ${who}`, `Disabled account ${who}`), account_enabled: (who) => t(`เปิดบัญชี ${who} อีกครั้ง`, `Enabled account ${who}`),
  account_expired: (who) => t(`บัญชี ${who} หมดอายุ`, `Account ${who} expired`), account_recovered: (who) => t(`กู้บัญชี ${who} จากคำสั่งบนเครื่อง`, `Recovered account ${who} from the local command`),
  totp_enabled: (who) => t(`เปิดใช้ยืนยันสองชั้นให้ ${who}`, `Enabled two-step sign-in for ${who}`), totp_disabled: (who) => t(`ปิดยืนยันสองชั้นให้ ${who}`, `Disabled two-step sign-in for ${who}`), totp_reset: (who) => t(`รีเซ็ตยืนยันสองชั้นของ ${who}`, `Reset two-step sign-in for ${who}`), audit_retention: () => t("ลบประวัติตามอายุที่กำหนด", "Removed old audit entries"),
  password_changed: () => t("เปลี่ยนรหัสผ่านของตัวเอง", "Changed their own password"), password_reset: (who) => t(`ตั้งรหัสผ่านใหม่ให้ ${who}`, `Set a new password for ${who}`),
  invite_created: (who) => t(`สร้างคำเชิญให้ ${who}`, `Created an invite for ${who}`), invite_revoked: (who) => t(`ยกเลิกคำเชิญของ ${who}`, `Revoked the invite for ${who}`), invite_accepted: (who) => t(`${who} รับคำเชิญแล้ว`, `${who} accepted the invite`),
  project_created: () => t("สร้างโปรเจกต์", "Created the project"), member_added: (who) => t(`เพิ่ม ${who} เข้าโปรเจกต์`, `Added ${who} to the project`), member_updated: (who) => t(`แก้สิทธิ์ของ ${who}`, `Changed access for ${who}`), member_removed: (who) => t(`นำ ${who} ออกจากโปรเจกต์`, `Removed ${who} from the project`),
  rule_updated: (who) => t(`แก้ผู้อนุมัติขั้น ${stageName(who)}`, `Approvers for ${stageName(who)}`), policy_updated: () => t("แก้กติกากันอนุมัติกันเอง", "Changed separation of duties"), org_rules_updated: () => t("แก้กฎกลาง", "Changed organisation rules"), role_added: (who) => t(`เพิ่มบทบาท ${who}`, `Added role ${who}`), role_renamed: (who) => t(`เปลี่ยนชื่อบทบาท ${who}`, `Renamed role ${who}`), role_removed: (who) => t(`ลบบทบาท ${who}`, `Deleted role ${who}`),
  machine_paired: (who) => t(`จับคู่เครื่อง ${who}`, `Paired machine ${who}`), machine_revoked: (who) => t(`ตัดเครื่อง ${who}`, `Disconnected machine ${who}`),
  machine_accepts: (who) => t(`แก้ว่าใครส่งข้อความเข้าเครื่อง ${who} ได้`, `Changed who can send messages to ${who}`), message_released: (who) => t(`ยอมให้ส่งข้อความของ ${who}`, `Allowed a message from ${who}`), message_declined: (who) => t(`ไม่ให้ส่งข้อความของ ${who}`, `Refused a message from ${who}`),
  delegation_created: (who) => t(`มอบบทบาทให้ ${who} แทนชั่วคราว`, `Delegated roles to ${who}`), delegation_ended: (who) => t(`เลิกมอบบทบาทให้ ${who}`, `Ended delegation to ${who}`),
  webhook_created: (who) => t(`เพิ่มที่แจ้งเตือน ${who}`, `Added webhook ${who}`), webhook_updated: (who) => t(`แก้ที่แจ้งเตือน ${who}`, `Changed webhook ${who}`), webhook_deleted: (who) => t(`ลบที่แจ้งเตือน ${who}`, `Deleted webhook ${who}`),
  work_handed_over: (who) => t(`เปลี่ยนผู้รับผิดชอบงาน ${who}`, `Handed over work ${who}`),
  work_machine_moved: (who) => t(`ย้ายเครื่องรับคำตอบของงาน ${who}`, `Moved which machine gets answers for ${who}`),
  token_created: (who) => t(`สร้างรหัส API ${who}`, `Created token ${who}`), token_revoked: (who) => t(`ยกเลิกรหัส API ${who}`, `Revoked token ${who}`),
  rule_set_created: (who) => t(`สร้างชุดกฎ ${who}`, `Created rule set ${who}`), rule_set_updated: (who) => t(`แก้ชุดกฎ ${who}`, `Updated rule set ${who}`),
  rule_set_deleted: (who) => t(`ลบชุดกฎ ${who}`, `Deleted rule set ${who}`), rule_set_applied: (who) => t(`ใช้ชุดกฎ ${who}`, `Applied rule set ${who}`), rule_set_imported: (who) => t(`นำเข้าชุดกฎ ${who}`, `Imported rule set ${who}`),
  template_saved: (who) => t(`บันทึกแม่แบบ ${who}`, `Saved template ${who}`), template_deleted: (who) => t(`ลบแม่แบบ ${who}`, `Deleted template ${who}`),
  plan_saved: () => t("เปิดปิดขั้นของโปรเจกต์", "Changed the project's stages"),
  context_repo_saved: (who) => t(`บันทึก repo อ้างอิง ${who}`, `Saved reference repo ${who}`), context_repo_removed: (who) => t(`ลบ repo อ้างอิง ${who}`, `Removed reference repo ${who}`),
};
export const auditTitle = (a: AuditItem) => a.action === "login_failed" && a.detail.reason === "disabled" ? t("เข้าไม่ได้ เพราะบัญชีถูกปิด", "Could not sign in, the account is disabled") : TITLE[a.action]?.(msg(a.target ?? "")) ?? a.action;

const FIELD: Record<string, string> = { url: t("ที่อยู่", "Address"), branch: "Branch", note: t("คำอธิบาย", "Note"), isAuditor: t("ผู้ตรวจสอบ", "Auditor"), expiresOn: t("ใช้ได้ถึง", "Works until"), idleMinutes: t("ออกจากระบบเองเมื่อไม่ได้ใช้ (นาที)", "Sign out when idle (minutes)"), confirmPassword: t("ถามรหัสผ่านก่อนอนุมัติ", "Ask for the password before approving"), requireTotp: t("บังคับยืนยันสองชั้น", "Require two-step sign-in"), allowedNetworks: t("เครือข่ายที่อนุญาต", "Allowed networks"), auditKeepDays: t("เก็บประวัติ (วัน)", "Audit retention (days)"), responsible: t("คนดูแล", "Responsible"), name: t("ชื่อ", "Name"), username: t("ชื่อผู้ใช้", "Username"), isAdmin: t("ผู้ดูแล", "Admin"), roles: t("บทบาท", "Roles"), ownerCanApprove: t("เจ้าของงานอนุมัติเองได้", "Owners can approve their own work"), oneManyRoles: t("คนเดียวนับได้หลายบทบาท", "One person counts for several roles"), accepts: t("รับข้อความ", "Messages"), lockOwner: t("ห้ามเจ้าของงานอนุมัติเองทุกโปรเจกต์", "Owners cannot approve their own work in any project"), lockRoles: t("หนึ่งคนหนึ่งบทบาททุกโปรเจกต์", "One role per person in every project"), enabled: t("เปิดใช้", "Enabled"), stages: t("ขั้นที่เปิด", "Stages on") };
const isGroups = (v: unknown): v is Requirement[] => Array.isArray(v) && v.length > 0 && v.every(Array.isArray);
const WORD: Record<string, string> = { new: t("รอคัดกรอง", "To triage"), accepted: t("รับแก้", "Accepted"), closed: t("ปิดแล้ว", "Closed"), dismissed: t("ไม่ใช่ bug", "Not a bug"), all: t("ทุกอย่าง", "Everything"), choices: t("เฉพาะการกดเลือก", "Choices only"), ask: t("ถามก่อนทุกครั้ง", "Ask every time") };
const say = (v: unknown): string => typeof v === "string" && v in WORD ? WORD[v] : typeof v === "boolean" ? (v ? t("ใช่", "yes") : t("ไม่", "no")) : isGroups(v) ? v.map((g) => g.join(t(" หรือ ", " or "))).join(t(" และ ", " and ")) : Array.isArray(v) ? v.join(", ") || t("ไม่มี", "None") : v === null || v === undefined || v === "" ? t("ไม่มี", "None") : String(v);
const isMap = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** สรุปสิ่งที่เปลี่ยนเป็นประโยคสั้น ค่าที่ไม่รู้จักไม่แสดง */
export function auditDetail(a: AuditItem): string {
  const d = a.detail, out: string[] = [];
  if ("before" in d || "after" in d) {
    if (isMap(d.before) && isMap(d.after)) {
      const before = d.before, after = d.after;
      for (const k of Object.keys(after)) if (say(before[k]) !== say(after[k])) out.push(t(`${FIELD[k] ?? k} จาก ${say(before[k])} เป็น ${say(after[k])}`, `${FIELD[k] ?? k} from ${say(before[k])} to ${say(after[k])}`));
    } else out.push(t(`จาก ${say(d.before)} เป็น ${say(d.after)}`, `from ${say(d.before)} to ${say(d.after)}`));
  }
  if (Array.isArray(d.tookOver) && d.tookOver.length) out.push(t(`รับช่วงดูแล ${say(d.tookOver)}`, `Took over ${say(d.tookOver)}`));
  if (typeof d.username === "string") out.push(t(`ชื่อผู้ใช้ ${d.username}`, `Username ${d.username}`));
  if ("roles" in d) out.push(t(`บทบาท ${say(d.roles)}`, `Role ${say(d.roles)}`));
  if (d.isAdmin === true) out.push(t("เป็นผู้ดูแล", "Admin"));
  if (d.isAuditor === true) out.push(t("เป็นผู้ตรวจสอบ", "Auditor"));
  if (typeof d.expiresOn === "string") out.push(t(`ใช้ได้ถึง ${d.expiresOn}`, `Works until ${d.expiresOn}`));
  if (d.reason === "account_expired") out.push(t("เพราะบัญชีเจ้าของหมดอายุ", "Because the owner's account expired"));
  if (typeof d.owner === "string") out.push(t(`ของ ${d.owner}`, `Belongs to ${d.owner}`));
  if (d.reason === "takeover") out.push(t("รับช่วงเพราะผู้ดูแลเดิมถูกปิดบัญชี", "Took over because the last admin was disabled"));
  if (d.reason === "member_removed") out.push(t("เพราะเจ้าของถูกนำออกจากโปรเจกต์", "Because the owner was removed from the project"));
  if (d.reason === "account_disabled") out.push(t("เพราะเจ้าของถูกปิดบัญชี", "Because the owner was disabled"));
  const count: [string, (n: number) => string][] = [["sessions", (n) => t(`ออกจากระบบ ${n} ที่`, `Signs out ${n} sessions`)], ["ended", (n) => t(`ออกจากระบบ ${n} ที่`, `Signs out ${n} sessions`)], ["machines", (n) => t(`ตัด ${n} เครื่อง`, `Disconnected ${n} machines`)], ["stopped", (n) => t(`หยุดส่ง ${n} รายการ`, `Stopped ${n} deliveries`)]];
  for (const [k, f] of count) if (typeof d[k] === "number" && d[k] > 0) out.push(f(d[k]));
  return out.join(", ");
}
