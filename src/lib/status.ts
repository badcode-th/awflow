import { questionLabel } from "./questions";
import type { GateItem, WorkItem } from "./types";
import { t } from "@/lib/i18n";
export type Tone = "ok" | "wait" | "info" | "bad" | "plain";
export interface Label { text: string; tone: Tone }

/** บอกเฉพาะสิ่งที่รู้จริง: "agent รับแล้ว" ขึ้นได้เมื่อ AI-DLC บันทึกผลแล้วเท่านั้น */
export function gateLabel(g: GateItem): Label {
  const d = g.delivery;
  if (g.closedAt) {
    if (g.outcome === "approved") return { text: t("agent รับไปทำต่อแล้ว", "The agent has it and is working"), tone: "ok" };
    if (g.outcome === "changed") return { text: t("agent รับคำขอแก้ไขแล้ว", "The agent has your change request"), tone: "info" };
    return { text: t("gate ปิดแล้ว", "Closed"), tone: "plain" };
  }
  const word = d?.kind === "change" ? t("ขอแก้ไขแล้ว", "Changes requested") : t("อนุมัติแล้ว", "Approved");
  if (d?.status === "failed") return { text: t("agent ยังไม่ได้รับ", "The agent has not received it"), tone: "bad" };
  if (d?.status === "held") return { text: t(`${word} รอเจ้าของเครื่อง`, `${word}, waiting for the machine owner`), tone: "plain" };
  if (d?.status === "sent") return { text: t("ส่งแล้ว รอ agent", "Sent, waiting for the agent"), tone: "info" };
  if (d?.status === "queued" && d.chatOpen && d.behind && g.online) return { text: t(`${word} รอ pull`, `${word}, waiting for a pull`), tone: "plain" };
  if (d?.status === "queued" && d.chatOpen && g.online) return { text: t(`${word} รอปิดแชต`, `${word}, waiting for the chat to close`), tone: "plain" };
  if (d?.status === "queued") return { text: g.online ? t(`${word} กำลังส่ง`, `${word}, sending`) : t(`${word} รอเครื่องออนไลน์`, `${word}, waiting for the machine`), tone: g.online ? "info" : "plain" };
  if (g.mine) return { text: t("รอคุณอนุมัติ", "Waiting for you"), tone: "wait" };
  const left = g.approvals.filter((a) => !a.by).map((a) => a.roles.join(t(" หรือ ", " or ")));
  return { text: t(`รอ ${left.join(t(" และ ", " and "))}`, `Waits for ${left.join(t(" และ ", " and "))}`), tone: "plain" };
}
export function workLabel(w: WorkItem): Label {
  if (w.gate) return gateLabel(w.gate);
  if (w.lifecycle === "complete") return { text: t("เสร็จแล้ว", "Finished"), tone: "ok" };
  if (w.lifecycle === "archived") return { text: t("เก็บแล้ว", "Archived"), tone: "plain" };
  if (w.question) return w.question.answer ? questionLabel(w.question) : { text: t("agent มีคำถาม", "The agent has a question"), tone: w.question.canAnswer ? "wait" : "plain" };
  if (w.questions) return { text: t("agent มีคำถาม ตอบในแชต", "The agent has a question. Answer in the chat"), tone: "wait" };
  if (w.lifecycle === "parked") return { text: t("พักไว้", "Parked"), tone: "plain" };
  return { text: t("ยังไม่ถึงจุดรออนุมัติ", "Not at an approval yet"), tone: "plain" };
}
