import { stageName } from "./stages";
import type { WorkEvent } from "./types";
import { t } from "@/lib/i18n";

const LABEL: Record<string, string> = {
  WORKFLOW_STARTED: t("เริ่มงาน", "Work started"), WORKFLOW_COMPLETED: t("งานเสร็จ", "Work finished"), WORKFLOW_PARKED: t("พักงาน", "Work parked"), WORKFLOW_UNPARKED: t("กลับมาทำงานต่อ", "Work resumed"),
  STAGE_STARTED: t("เริ่มขั้น", "Stage started"), STAGE_COMPLETED: t("ขั้นเสร็จ", "Stage finished"), STAGE_SKIPPED: t("ข้ามขั้น", "Stage skipped"), STAGE_REVISING: t("agent เริ่มแก้ขั้น", "The agent started revising"),
  STAGE_AWAITING_APPROVAL: t("หยุดรอคนอนุมัติ", "Waiting for a person to approve"), GATE_APPROVED: t("บันทึกการอนุมัติแล้ว", "Approval recorded"), GATE_REJECTED: t("บันทึกคำขอแก้ไขแล้ว", "Change request recorded"),
  QUESTION_ASKED: t("agent ถามคำถาม", "The agent asked a question"), DECISION_RECORDED: t("agent ถามคำถาม", "The agent asked a question"), QUESTION_ANSWERED: t("ได้คำตอบแล้ว", "Answer received"),
  REVIEW_REQUESTED: t("ส่งให้ AI อีกตัวตรวจ", "Sent to another AI for review"), REVIEW_COMPLETED: t("AI ตรวจเสร็จ", "AI review finished"), SENSOR_FAILED: t("ตัวตรวจอัตโนมัติพบปัญหา", "An automatic check found a problem"), ERROR_LOGGED: t("AI-DLC แจ้งปัญหา", "AI-DLC reported a problem"),
  SESSION_STARTED: t("เปิดแชต", "Chat opened"), SESSION_RESUMED: t("เปิดแชตเดิม", "Chat resumed"), SESSION_ENDED: t("ปิดแชต", "Chat closed"),
  agent_started: t("ส่งเข้าแชตแล้ว agent เริ่มทำ", "Sent to the chat, the agent started"), agent_finished: t("agent จบเทิร์น", "The agent finished its turn"), error: t("ส่งเข้าแชตไม่สำเร็จ", "Could not send to the chat"),
};
const PROBLEMS = new Set(["SENSOR_FAILED", "ERROR_LOGGED", "error"]);

export const isShown = (e: WorkEvent) => e.type in LABEL;
export const isProblem = (e: WorkEvent) => PROBLEMS.has(e.type);
export const eventTitle = (e: WorkEvent) => `${LABEL[e.type] ?? e.type}${e.stage ? `: ${stageName(e.stage)}` : ""}`;
export const eventSource = (e: WorkEvent) => (e.source === "aidlc" ? "AI-DLC" : t(`ตัวเชื่อม${e.machine ? t(` บน ${e.machine}`, ` on ${e.machine}`) : ""}`, `Connector${e.machine ? t(` บน ${e.machine}`, ` on ${e.machine}`) : ""}`));
