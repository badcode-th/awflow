import type { QuestionItem } from "./types";
import type { Label } from "./status";
import { t } from "@/lib/i18n";

const TYPES: Record<string, string> = {
  "stage-question": t("คำถามก่อนเริ่มทำ", "Questions before starting"), "summary-confirmation": t("ยืนยันสรุปคำตอบ", "Confirm the summary"), "answer-mode": t("agent พร้อมถามแล้ว", "The agent is ready to ask"),
  "learnings-note": t("สิ่งที่อยากให้จำไว้", "What to remember"), "assumption-confirmation": t("ยืนยันข้อสันนิษฐาน", "Confirm assumptions"), "artifact-reuse": t("ใช้เอกสารเดิมหรือทำใหม่", "Reuse or redo documents"),
  "verification-command": t("คำสั่งที่ใช้ทดสอบ", "Test command"), "construction-policy": t("วิธีทำงานช่วงเขียนโค้ด", "How to work while building"), "autonomy-choice": t("ให้ agent ทำต่อเองแค่ไหน", "How far the agent may go alone"),
  chat: t("agent หยุดรอคำตอบ", "The agent stopped for an answer"),
};
export const questionName = (type: string) => TYPES[type] ?? t("agent ถาม", "Questions from agents");

export function questionLabel(q: QuestionItem): Label {
  const s = q.answer?.status;
  if (q.closedAt) return q.outcome === "answered" ? { text: t("agent รับคำตอบแล้ว", "The agent has the answer"), tone: "ok" } : { text: t("คำถามปิดแล้ว", "Question closed"), tone: "plain" };
  if (s === "failed") return { text: t("agent ยังไม่ได้รับคำตอบ", "The agent has not received the answer"), tone: "bad" };
  if (s === "held") return { text: t("ตอบแล้ว รอเจ้าของเครื่อง", "Answered, waiting for the machine owner"), tone: "plain" };
  if (s === "sent") return { text: t("ส่งแล้ว รอ agent", "Sent, waiting for the agent"), tone: "info" };
  if (s === "queued" && q.answer?.chatOpen && q.answer.behind && q.online) return { text: t("ตอบแล้ว รอ pull", "Answered, waiting for a pull"), tone: "plain" };
  if (s === "queued" && q.answer?.chatOpen && q.online) return { text: t("ตอบแล้ว รอปิดแชต", "Answered, waiting for the chat to close"), tone: "plain" };
  if (s === "queued") return q.online ? { text: t("ตอบแล้ว กำลังส่ง", "Answered, sending"), tone: "info" } : { text: t("ตอบแล้ว รอเครื่องออนไลน์", "Answered, waiting for the machine"), tone: "plain" };
  return { text: t("รอคำตอบ", "Waiting for an answer"), tone: q.canAnswer ? "wait" : "plain" };
}
/** คำถามที่คนนี้ยังตอบได้ */
export const toAnswer = (q: QuestionItem) => !q.closedAt && q.canAnswer && (!q.answer || q.answer.status === "stale");
