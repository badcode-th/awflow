import { stageName, type Requirement } from "./stages";
import type { AuditAction, AuditItem, AuditTopic } from "./types";

export const TOPICS: [AuditTopic, string][] = [["login", "เข้าสู่ระบบ"], ["account", "บัญชี"], ["member", "คนในโปรเจกต์"], ["rule", "กฎการอนุมัติ"], ["machine", "เครื่อง"]];

const TITLE: Record<AuditAction, (t: string) => string> = {
  login: () => "เข้าสู่ระบบ", login_failed: () => "ใส่รหัสผ่านผิด", logout: () => "ออกจากระบบ",
  account_created: (t) => `สร้างบัญชี ${t}`, account_updated: (t) => `แก้บัญชี ${t}`, account_disabled: (t) => `ปิดบัญชี ${t}`, account_enabled: (t) => `เปิดบัญชี ${t} อีกครั้ง`,
  password_changed: () => "เปลี่ยนรหัสผ่านของตัวเอง", password_reset: (t) => `ตั้งรหัสผ่านใหม่ให้ ${t}`,
  project_created: () => "สร้างโปรเจกต์", member_added: (t) => `เพิ่ม ${t} เข้าโปรเจกต์`, member_updated: (t) => `แก้สิทธิ์ของ ${t}`, member_removed: (t) => `นำ ${t} ออกจากโปรเจกต์`,
  rule_updated: (t) => `แก้ผู้อนุมัติขั้น ${stageName(t)}`, policy_updated: () => "แก้กติกากันอนุมัติกันเอง", org_rules_updated: () => "แก้กฎกลาง",
  machine_paired: (t) => `จับคู่เครื่อง ${t}`, machine_revoked: (t) => `ตัดเครื่อง ${t}`,
  machine_accepts: (t) => `แก้ว่าใครส่งข้อความเข้าเครื่อง ${t} ได้`, message_released: (t) => `ยอมให้ส่งข้อความของ ${t}`, message_declined: (t) => `ไม่ให้ส่งข้อความของ ${t}`,
  delegation_created: (t) => `มอบบทบาทให้ ${t} แทนชั่วคราว`, delegation_ended: (t) => `เลิกมอบบทบาทให้ ${t}`,
  webhook_created: (t) => `เพิ่มที่แจ้งเตือน ${t}`, webhook_updated: (t) => `แก้ที่แจ้งเตือน ${t}`, webhook_deleted: (t) => `ลบที่แจ้งเตือน ${t}`,
};
export const auditTitle = (a: AuditItem) => a.action === "login_failed" && a.detail.reason === "disabled" ? "เข้าไม่ได้ เพราะบัญชีถูกปิด" : TITLE[a.action]?.(a.target ?? "") ?? a.action;

const FIELD: Record<string, string> = { name: "ชื่อ", username: "ชื่อผู้ใช้", isAdmin: "ผู้ดูแล", roles: "บทบาท", ownerCanApprove: "เจ้าของงานอนุมัติเองได้", oneManyRoles: "คนเดียวนับได้หลายบทบาท", accepts: "รับข้อความ", lockOwner: "ห้ามเจ้าของงานอนุมัติเองทุกโปรเจกต์", lockRoles: "หนึ่งคนหนึ่งบทบาททุกโปรเจกต์", enabled: "เปิดใช้" };
const isGroups = (v: unknown): v is Requirement[] => Array.isArray(v) && v.length > 0 && v.every(Array.isArray);
const WORD: Record<string, string> = { all: "ทุกอย่าง", choices: "เฉพาะการกดเลือก", ask: "ถามก่อนทุกครั้ง" };
const say = (v: unknown): string => typeof v === "string" && v in WORD ? WORD[v] : typeof v === "boolean" ? (v ? "ใช่" : "ไม่") : isGroups(v) ? v.map((g) => g.join(" หรือ ")).join(" และ ") : Array.isArray(v) ? v.join(", ") || "ไม่มี" : v === null || v === undefined || v === "" ? "ไม่มี" : String(v);
const isMap = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** สรุปสิ่งที่เปลี่ยนเป็นประโยคสั้น ค่าที่ไม่รู้จักไม่แสดง */
export function auditDetail(a: AuditItem): string {
  const d = a.detail, out: string[] = [];
  if ("before" in d || "after" in d) {
    if (isMap(d.before) && isMap(d.after)) {
      const before = d.before, after = d.after;
      for (const k of Object.keys(after)) if (say(before[k]) !== say(after[k])) out.push(`${FIELD[k] ?? k} จาก ${say(before[k])} เป็น ${say(after[k])}`);
    } else out.push(`จาก ${say(d.before)} เป็น ${say(d.after)}`);
  }
  if (Array.isArray(d.tookOver) && d.tookOver.length) out.push(`รับช่วงดูแล ${say(d.tookOver)}`);
  if (typeof d.username === "string") out.push(`ชื่อผู้ใช้ ${d.username}`);
  if ("roles" in d) out.push(`บทบาท ${say(d.roles)}`);
  if (d.isAdmin === true) out.push("เป็นผู้ดูแล");
  if (typeof d.owner === "string") out.push(`ของ ${d.owner}`);
  if (d.reason === "takeover") out.push("รับช่วงเพราะผู้ดูแลเดิมถูกปิดบัญชี");
  if (d.reason === "member_removed") out.push("เพราะเจ้าของถูกนำออกจากโปรเจกต์");
  if (d.reason === "account_disabled") out.push("เพราะเจ้าของถูกปิดบัญชี");
  const count: [string, (n: number) => string][] = [["sessions", (n) => `ออกจากระบบ ${n} ที่`], ["ended", (n) => `ออกจากระบบ ${n} ที่`], ["machines", (n) => `ตัด ${n} เครื่อง`], ["stopped", (n) => `หยุดส่ง ${n} รายการ`]];
  for (const [k, f] of count) if (typeof d[k] === "number" && d[k] > 0) out.push(f(d[k]));
  return out.join(", ");
}
