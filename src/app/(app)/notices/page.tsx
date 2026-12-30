"use client";
import Link from "next/link";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { BigButton, Choose, Empty, Load, PageHead } from "@/components/bits";
import { NOTICE_TITLE, NoticeText, useReadNotices } from "@/components/notice";
import { Pager, Tabs, UrlFind, useTab, useUrl } from "@/components/paged";
import { useProject } from "@/components/shell";
import { api } from "@/lib/api";
import { fmtDay, fmtTime } from "@/lib/format";
import { pageFrom } from "@/lib/pages";
import type { Notice, Notices } from "@/lib/types";
import { t } from "@/lib/i18n";

const SIZE = 25;
const KINDS = [["all", t("ทุกเรื่อง", "Everything")], ...Object.entries(NOTICE_TITLE)] as const;
/** รายการเรียงตามเวลามาแล้ว วันเดียวกันจึงอยู่ติดกันเสมอ */
const byDay = (xs: Notice[]) => xs.reduce<[string, Notice[]][]>((days, x) => { const day = fmtDay(x.at), last = days.at(-1); if (last?.[0] === day) last[1].push(x); else days.push([day, [x]]); return days; }, []);

export default function Page() {
  const { project } = useProject(), [url, setUrl] = useUrl(), [tab, setTab] = useTab(["unread", "all"]), read = useReadNotices();
  const page = pageFrom(url.get("page")), kind = KINDS.find(([k]) => k === url.get("kind"))?.[0] ?? "all", find = url.get("q");
  const path = `/me/notices?${new URLSearchParams({ page: String(page), size: String(SIZE), ...(tab === "unread" && { unread: "1" }), ...(kind !== "all" && { kind }), ...(find && { q: find }), ...(project && { project }) })}`;
  const q = useQuery({ queryKey: ["notices", path], queryFn: () => api<Notices>(path), placeholderData: keepPreviousData });
  const filtered = Boolean(find || project || kind !== "all");
  return (
    <>
      <PageHead title={t("แจ้งเตือน", "Notifications")} action={!filtered && q.data?.unread ? <BigButton variant="outline" disabled={read.isPending} onClick={() => read.mutate(undefined)}>{t("อ่านทั้งหมดแล้ว", "Mark all as read")}</BigButton> : undefined} />
      <Load q={q}>{(d) => (
        <>
          <Tabs label={t("แจ้งเตือน", "Notifications")} value={tab} onChange={setTab} tabs={[["unread", t("ยังไม่อ่าน", "Unread"), d.unread], ["all", t("ทั้งหมด", "All"), d.all]]} />
          {(filtered || (tab === "unread" ? d.unread : d.all) > 8) && <div className="grid gap-3 sm:flex sm:flex-wrap sm:items-end">
            <div className="sm:w-56"><UrlFind key={tab} label={t("ค้นหางาน คน หรือโปรเจกต์", "Search work, person or project")} /></div>
            <Choose label={t("เรื่อง", "About")} value={kind} options={KINDS} onChange={(v) => setUrl({ kind: v === "all" ? null : v, page: null })} />
          </div>}
          <div data-paged className={`scroll-mt-4 space-y-4 ${q.isPlaceholderData ? "opacity-60" : ""}`}>
            {!d.items.length && <Empty title={d.total ? t("ไม่มีรายการในหน้านี้", "Nothing on this page") : filtered ? t("ไม่มีรายการที่ตรงกับตัวกรอง", "Nothing matches") : tab === "unread" ? t("ไม่มีเรื่องใหม่", "Nothing new") : t("ยังไม่มีแจ้งเตือน", "No notifications yet")} />}
            {byDay(d.items).map(([day, xs]) => (
              <section key={day}>
                <h2 className="mb-1 font-semibold">{day}</h2>
                <ul className="divide-y border-y">{xs.map((x) => (
                  <li key={x.id} className="hover:bg-muted"><Link href={x.href} onClick={() => { if (!x.readAt) read.mutate([x.id]); }} className="block py-2 leading-snug outline-none md:grid md:grid-cols-[1fr_1.15fr_10rem] md:items-baseline md:gap-x-4 md:py-1.5 md:text-[15px] focus-visible:ring-3 focus-visible:ring-ring/50"><NoticeText x={x} time={fmtTime(x.at)} /></Link></li>
                ))}</ul>
              </section>
            ))}
            <Pager page={page} size={SIZE} total={d.total} onPage={(n) => setUrl({ page: n })} />
          </div>
        </>
      )}</Load>
    </>
  );
}
