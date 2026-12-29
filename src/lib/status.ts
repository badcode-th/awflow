import { questionLabel } from "./questions";
import type { GateItem, WorkItem } from "./types";
export type Tone = "ok" | "wait" | "info" | "bad" | "plain";
export interface Label { text: string; tone: Tone }

/** บอกเฉพาะสิ่งที่รู้จริง: "agent รับแล้ว" ขึ้นได้เมื่อ AI-DLC บันทึกผลแล้วเท่านั้น */
export function gateLabel(g: GateItem): Label {
  const d = g.delivery;
  if (g.closedAt) {
    if (g.outcome === "approved") return { text: "agent รับไปทำต่อแล้ว", tone: "ok" };
    if (g.outcome === "changed") return { text: "agent รับคำขอแก้ไขแล้ว", tone: "info" };
    return { text: "gate ปิดแล้ว", tone: "plain" };
  }
  const word = d?.kind === "change" ? "ขอแก้ไขแล้ว" : "อนุมัติแล้ว";
  if (d?.status === "failed") return { text: "agent ยังไม่ได้รับ", tone: "bad" };
  if (d?.status === "held") return { text: `${word} รอเจ้าของเครื่อง`, tone: "plain" };
  if (d?.status === "sent") return { text: "ส่งแล้ว รอ agent", tone: "info" };
  if (d?.status === "queued") return { text: g.online ? `${word} กำลังส่ง` : `${word} รอเครื่องออนไลน์`, tone: g.online ? "info" : "plain" };
  if (g.mine) return { text: "รอคุณอนุมัติ", tone: "wait" };
  const left = g.approvals.filter((a) => !a.by).map((a) => a.roles.join(" หรือ "));
  return { text: `รอ ${left.join(" และ ")}`, tone: "plain" };
}
export function workLabel(w: WorkItem): Label {
  if (w.gate) return gateLabel(w.gate);
  if (w.lifecycle === "complete") return { text: "เสร็จแล้ว", tone: "ok" };
  if (w.lifecycle === "archived") return { text: "เก็บแล้ว", tone: "plain" };
  if (w.question) return w.question.answer ? questionLabel(w.question) : { text: "agent มีคำถาม", tone: w.question.canAnswer ? "wait" : "plain" };
  if (w.questions) return { text: "agent มีคำถาม ตอบในแชต", tone: "wait" };
  if (w.lifecycle === "parked") return { text: "พักไว้", tone: "plain" };
  return { text: "ยังไม่ถึงจุดรออนุมัติ", tone: "plain" };
}
