import { stageName } from "./stages";
import type { WorkEvent } from "./types";

const LABEL: Record<string, string> = {
  WORKFLOW_STARTED: "เริ่มงาน", WORKFLOW_COMPLETED: "งานเสร็จ", WORKFLOW_PARKED: "พักงาน", WORKFLOW_UNPARKED: "กลับมาทำงานต่อ",
  STAGE_STARTED: "เริ่มขั้น", STAGE_COMPLETED: "ขั้นเสร็จ", STAGE_SKIPPED: "ข้ามขั้น", STAGE_REVISING: "agent เริ่มแก้ขั้น",
  STAGE_AWAITING_APPROVAL: "หยุดรอคนอนุมัติ", GATE_APPROVED: "บันทึกการอนุมัติแล้ว", GATE_REJECTED: "บันทึกคำขอแก้ไขแล้ว",
  QUESTION_ASKED: "agent ถามคำถาม", DECISION_RECORDED: "agent ถามคำถาม", QUESTION_ANSWERED: "ได้คำตอบแล้ว",
  REVIEW_REQUESTED: "ส่งให้ AI อีกตัวตรวจ", REVIEW_COMPLETED: "AI ตรวจเสร็จ", SENSOR_FAILED: "ตัวตรวจอัตโนมัติพบปัญหา", ERROR_LOGGED: "AI-DLC แจ้งปัญหา",
  SESSION_STARTED: "เปิดแชต", SESSION_RESUMED: "เปิดแชตเดิม", SESSION_ENDED: "ปิดแชต",
  agent_started: "ส่งเข้าแชตแล้ว agent เริ่มทำ", agent_finished: "agent จบเทิร์น", error: "ส่งเข้าแชตไม่สำเร็จ",
};
const PROBLEMS = new Set(["SENSOR_FAILED", "ERROR_LOGGED", "error"]);

export const isShown = (e: WorkEvent) => e.type in LABEL;
export const isProblem = (e: WorkEvent) => PROBLEMS.has(e.type);
export const eventTitle = (e: WorkEvent) => `${LABEL[e.type] ?? e.type}${e.stage ? `: ${stageName(e.stage)}` : ""}`;
export const eventSource = (e: WorkEvent) => (e.source === "aidlc" ? "AI-DLC" : `ตัวเชื่อม${e.machine ? ` บน ${e.machine}` : ""}`);
