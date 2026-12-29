import type { QuestionItem } from "./types";
import type { Label } from "./status";

const TYPES: Record<string, string> = {
  "stage-question": "คำถามก่อนเริ่มทำ", "summary-confirmation": "ยืนยันสรุปคำตอบ", "answer-mode": "เลือกวิธีตอบคำถาม",
  "learnings-note": "สิ่งที่อยากให้จำไว้", "assumption-confirmation": "ยืนยันข้อสันนิษฐาน", "artifact-reuse": "ใช้เอกสารเดิมหรือทำใหม่",
  "verification-command": "คำสั่งที่ใช้ทดสอบ", "construction-policy": "วิธีทำงานช่วงเขียนโค้ด", "autonomy-choice": "ให้ agent ทำต่อเองแค่ไหน",
  chat: "agent หยุดรอคำตอบ",
};
export const questionName = (type: string) => TYPES[type] ?? "agent ถาม";

export function questionLabel(q: QuestionItem): Label {
  const s = q.answer?.status;
  if (q.closedAt) return q.outcome === "answered" ? { text: "agent รับคำตอบแล้ว", tone: "ok" } : { text: "คำถามปิดแล้ว", tone: "plain" };
  if (s === "failed") return { text: "agent ยังไม่ได้รับคำตอบ", tone: "bad" };
  if (s === "held") return { text: "ตอบแล้ว รอเจ้าของเครื่อง", tone: "plain" };
  if (s === "sent") return { text: "ส่งแล้ว รอ agent", tone: "info" };
  if (s === "queued") return q.online ? { text: "ตอบแล้ว กำลังส่ง", tone: "info" } : { text: "ตอบแล้ว รอเครื่องออนไลน์", tone: "plain" };
  return { text: "รอคำตอบ", tone: q.canAnswer ? "wait" : "plain" };
}
/** คำถามที่คนนี้ยังตอบได้ */
export const toAnswer = (q: QuestionItem) => !q.closedAt && q.canAnswer && (!q.answer || q.answer.status === "stale");
