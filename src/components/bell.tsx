"use client";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell as Icon } from "lucide-react";
import { cn } from "cn";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { api, post } from "@/lib/api";
import { fmtAt } from "@/lib/format";
import type { Notices } from "@/lib/types";
import { t } from "@/lib/i18n";

const TITLE: Record<Notices["items"][number]["kind"], string> = {
  gate: t("มีเรื่องรอคุณอนุมัติ", "Waiting for your approval"), question: t("agent มีคำถาม", "The agent has a question"), held: t("มีข้อความรอคุณอนุญาต", "A message is waiting for your OK"), failed: t("ส่งให้ agent ไม่สำเร็จ", "Could not reach the agent"), changed: t("มีฉบับใหม่ก่อนส่งถึง agent", "Changed before it reached the agent"), delegated: t("มีคนให้คุณอนุมัติแทน", "You can approve for someone"), handover: t("มีงานที่ส่งต่อมาให้คุณ", "Work was handed over to you"),
};

export function Bell() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["notices"], queryFn: () => api<Notices>("/me/notices") });
  const read = useMutation({ mutationFn: (ids?: string[]) => post("/me/notices", { ids }), onSettled: () => qc.invalidateQueries({ queryKey: ["notices"] }) });
  const n = q.data?.unread ?? 0;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={n ? t(`แจ้งเตือน ยังไม่อ่าน ${n} เรื่อง`, `Notifications, ${n} unread`) : t("แจ้งเตือน", "Notifications")} className="relative grid size-11 shrink-0 place-items-center rounded-md outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
        <Icon className="size-5" />{n > 0 && <span aria-hidden className="absolute top-1 right-0.5 min-w-5 rounded-sm bg-wait-bg px-1 text-center text-sm font-semibold text-wait">{n > 99 ? "99+" : n}</span>}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(24rem,calc(100vw-1.5rem))]">
        {!q.data?.items.length && <p className="p-3 text-muted-foreground">{t("ยังไม่มีแจ้งเตือน", "No notifications yet")}</p>}
        {q.data?.items.map((x) => (
          <DropdownMenuItem key={x.id} className="block px-3 py-2 text-base" render={<Link href={x.href} />} onClick={() => { if (!x.readAt) read.mutate([x.id]); }}>
            <span className={cn("block", !x.readAt && "font-semibold")}>{TITLE[x.kind]}{!x.readAt && <span className="sr-only">{" "}{t("ยังไม่อ่าน", "Unread")}</span>}</span>
            <span className="block text-[15px] text-muted-foreground">{x.body}, {fmtAt(x.at)}</span>
          </DropdownMenuItem>
        ))}
        {n > 0 && <DropdownMenuItem closeOnClick={false} className="min-h-10 justify-center border-t text-base" onClick={() => read.mutate(undefined)}>{t("อ่านทั้งหมดแล้ว", "Mark all as read")}</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
