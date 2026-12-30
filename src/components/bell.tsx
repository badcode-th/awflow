"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Bell as Icon } from "lucide-react";
import { NoticeText, useReadNotices } from "@/components/notice";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { api } from "@/lib/api";
import { fmtAt } from "@/lib/format";
import type { Notices } from "@/lib/types";
import { t } from "@/lib/i18n";

/** แสดงเฉพาะเรื่องใหม่ล่าสุดไม่กี่เรื่อง ที่เหลือและเรื่องเก่าอยู่ในหน้าแจ้งเตือน */
const SHOWN = 6;
export function Bell() {
  const q = useQuery({ queryKey: ["notices", "bell"], queryFn: () => api<Notices>(`/me/notices?unread=1&size=${SHOWN}`) });
  const read = useReadNotices(), n = q.data?.unread ?? 0;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={n ? t(`แจ้งเตือน ยังไม่อ่าน ${n} เรื่อง`, `Notifications, ${n} unread`) : t("แจ้งเตือน", "Notifications")} className="relative grid size-11 shrink-0 place-items-center rounded-md outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
        <Icon className="size-5" />{n > 0 && <span aria-hidden className="absolute top-1 right-0.5 min-w-5 rounded-sm bg-wait-bg px-1 text-center text-sm font-semibold text-wait">{n > 99 ? "99+" : n}</span>}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(24rem,calc(100vw-1.5rem))]">
        {!q.data?.items.length && <p className="p-3 text-muted-foreground">{q.isError ? t("โหลดแจ้งเตือนไม่สำเร็จ", "Could not load notifications") : q.data ? t("ไม่มีเรื่องใหม่", "Nothing new") : t("กำลังโหลด", "Loading")}</p>}
        {q.data?.items.map((x) => (
          <DropdownMenuItem key={x.id} className="block px-3 py-1.5 text-base leading-snug" render={<Link href={x.href} />} onClick={() => read.mutate([x.id])}><NoticeText x={x} time={fmtAt(x.at)} /></DropdownMenuItem>
        ))}
        <DropdownMenuItem className="min-h-11 justify-center border-t text-base font-medium" render={<Link href="/notices" />}>{n > SHOWN ? t(`ดูทั้งหมด ยังไม่อ่านอีก ${n - SHOWN} เรื่อง`, `See all, ${n - SHOWN} more unread`) : t("ดูทั้งหมด", "See all")}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
