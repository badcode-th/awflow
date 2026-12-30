"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { post } from "@/lib/api";
import { join, gateName, stageName } from "@/lib/stages";
import { questionName } from "@/lib/questions";
import type { Notice } from "@/lib/types";
import { t } from "@/lib/i18n";

export const NOTICE_TITLE: Record<Notice["kind"], string> = {
  gate: t("รอคุณอนุมัติ", "Waiting for your approval"), question: t("agent มีคำถาม", "The agent has a question"), held: t("มีข้อความรอคุณอนุญาต", "A message is waiting for your OK"), failed: t("ส่งให้ agent ไม่สำเร็จ", "Could not reach the agent"), changed: t("มีฉบับใหม่ก่อนส่งถึง agent", "Changed before it reached the agent"), delegated: t("มีคนให้คุณอนุมัติแทน", "You can approve for someone"), handover: t("มีงานที่ส่งต่อมาให้คุณ", "Work was handed over to you"), reminder: t("ยังรอคุณอยู่", "Still waiting for you"), overdue: t("มีเรื่องค้างนานในโปรเจกต์ที่คุณดูแล", "Something has waited too long in your project"),
};
/** เรื่องที่แจ้งถึง เช่น ชื่อขั้นหรือชนิดคำถาม ทำให้แยกแจ้งเตือนของงานเดียวกันออกจากกันได้ */
const about = (x: Notice) => x.gate ? gateName(x.gate) : x.question ? `${questionName(x.question.type)}${x.question.stage ? ` ${join(t("ขั้น", "Stage"), stageName(x.question.stage))}` : ""}` : null;

/** บรรทัดแรกคือเรื่องอะไร บรรทัดสองคือของงานไหนและเพราะอะไร */
export function NoticeText({ x, time }: { x: Notice; time: string }) {
  const what = about(x), why = x.closed && (x.kind === "gate" || x.kind === "question") ? t("จบแล้ว", "Closed") : NOTICE_TITLE[x.kind];
  return <>
    <span className={cn("block wrap-anywhere", !x.readAt && "font-semibold")}>{what ?? NOTICE_TITLE[x.kind]}{!x.readAt && <span className="sr-only">{" "}{t("ยังไม่อ่าน", "Unread")}</span>}</span>
    <span className="block text-sm wrap-anywhere text-muted-foreground">{x.body}{x.project && `, ${x.project}`}</span>
    {/* ถ้าตัวครอบเป็น grid บรรทัดนี้ไปอยู่คอลัมน์ขวา แต่ละเรื่องจึงเหลือบรรทัดเดียวบนจอกว้าง */}
    <span className="block text-sm text-muted-foreground">{what && `${why} `}{time}</span>
  </>;
}

/** ไม่ส่ง ids คืออ่านทั้งหมดแล้ว */
export function useReadNotices() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (ids?: string[]) => post("/me/notices", { ids }), onSettled: () => qc.invalidateQueries({ queryKey: ["notices"] }) });
}
