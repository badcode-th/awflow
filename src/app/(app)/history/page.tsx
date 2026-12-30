"use client";
import Link from "next/link";
import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Choose, DemoTag, Empty, Load, PageHead, Pill, TableBox, Two } from "@/components/bits";
import { Pager, UrlFind, useUrl } from "@/components/paged";
import { Pick } from "@/components/pick";
import { ReviewStats } from "@/components/review-stats";
import { useProject } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useMe } from "@/components/first-run";
import { api } from "@/lib/api";
import { toCsv } from "@/lib/csv";
import { bangkokDay, fmtAt } from "@/lib/format";
import { pageFrom } from "@/lib/pages";
import { people } from "@/lib/pick";
import { allStages, stageName } from "@/lib/stages";
import { useStages } from "@/lib/use-stages";
import type { Label } from "@/lib/status";
import type { HistoryItem, HistoryPage, ProjectItem } from "@/lib/types";
import { t } from "@/lib/i18n";

const SIZE = 25;
const KINDS = [["all", t("ทุกผล", "All results")], ["approve", t("อนุมัติ", "Approved")], ["change", t("ขอแก้ไข", "Changes requested")]] as const;
const RANGES = [["all", t("ทั้งหมด", "All")], ["0", t("วันนี้", "Today")], ["6", t("7 วัน", "7 days")], ["29", t("30 วัน", "30 days")], ["364", t("1 ปี", "1 year")]] as const;
const received = (h: HistoryItem): Label => h.delivery === "confirmed" ? { text: t(`รับแล้ว ${fmtAt(h.confirmedAt)}`, `Received ${fmtAt(h.confirmedAt)}`), tone: "ok" } : h.delivery === "failed" ? { text: t("ส่งไม่สำเร็จ", "Delivery failed"), tone: "bad" }
  : h.delivery === "stale" ? { text: t("ไม่ได้ใช้ผลนี้", "Not used"), tone: "plain" } : h.delivery ? { text: t("ยังไม่ยืนยัน", "Not confirmed"), tone: "plain" } : { text: t("รอบทบาทอื่น", "Waiting for other roles"), tone: "plain" };

export default function Page() {
  const me = useMe();
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api<ProjectItem[]>("/projects") });
  const { project } = useProject(), extra = useStages(), [url, setUrl] = useUrl(), [saving, setSaving] = useState(false);
  const page = pageFrom(url.get("page")), range = RANGES.find(([v]) => v === url.get("range"))?.[0] ?? "all", kind = KINDS.find(([v]) => v === url.get("kind"))?.[0] ?? "all", person = url.get("person"), stage = url.get("stage"), find = url.get("q");
  const path = (more: Record<string, string>) => `/history?${new URLSearchParams({ ...(find && { q: find }), ...(kind !== "all" && { kind }), ...(person && { person }), ...(stage && { stage }), ...(project && { project }), ...(range !== "all" && { from: bangkokDay(-Number(range)) }), ...more })}`;
  const here = path({ page: String(page), size: String(SIZE) });
  const q = useQuery({ queryKey: ["history", here], queryFn: () => api<HistoryPage>(here), placeholderData: keepPreviousData });
  const filter = (name: string) => (v: string) => setUrl({ [name]: v === "all" ? null : v, page: null });
  async function save() {
    setSaving(true);
    try {
      const xs: HistoryItem[] = [];
      for (let before: number | null = null; ;) {
        const { items }: HistoryPage = await api<HistoryPage>(path({ size: "1000", ...(before === null ? {} : { before: String(before) }) }));
        xs.push(...items);
        if (items.length < 1000) break;
        before = items[items.length - 1].serial;
      }
      const href = URL.createObjectURL(new Blob([toCsv([t("เลขที่", "No."), t("เวลา (ISO)", "Time (ISO)"), t("ผู้กด", "Decided by"), t("บทบาท", "Role"), t("ผล", "Result"), t("ความเห็น", "Comment"), t("งาน", "Work"), t("โปรเจกต์", "Project"), t("ขั้น", "Stage"), t("ฉบับ", "Version"), t("รหัสฉบับ", "Version code"), t("สถานะการส่ง", "Delivery")],
      xs.map((h) => [h.serial, h.at, h.name, h.roles.join(" / "), h.kind === "approve" ? t("อนุมัติ", "Approved") : t("ขอแก้ไข", "Changes requested"), h.note ?? "", h.work, h.project, stageName(h.stage), h.version, h.code, received(h).text]))], { type: "text/csv;charset=utf-8" }));
      Object.assign(document.createElement("a"), { href, download: "approval-history.csv" }).click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch (e) { toast.error((e as Error).message); } finally { setSaving(false); }
  }
  return (
    <>
      <PageHead title={t("ประวัติการอนุมัติ", "Approval history")} action={<BigButton variant="outline" disabled={saving || !q.data?.total} onClick={save}>{t("ดาวน์โหลด CSV", "Download CSV")}</BigButton>} />
      <div className="grid gap-3 sm:flex sm:flex-wrap sm:items-end">
        <div className="sm:w-56"><UrlFind label={t("ค้นหางาน คน ความเห็น หรือเลขที่", "Search work, person, comment or number")} /></div>
        <Choose label={t("ผล", "Result")} value={kind} options={KINDS} onChange={filter("kind")} />
        <Pick className="sm:w-56" label={t("ผู้กด", "Decided by")} value={person ?? "all"} options={[{ id: "all", name: t("ทุกคน", "Everyone") }, ...people(q.data?.people ?? [])]} onChange={filter("person")} />
        <Pick className="sm:w-56" label={t("ขั้น", "Stage")} value={stage ?? "all"} options={[{ id: "all", name: t("ทุกขั้น", "All stages") }, ...allStages(extra).map((s) => ({ id: s.slug, name: s.name, sub: s.slug }))]} onChange={filter("stage")} />
        <Choose label={t("ช่วงเวลา", "Period")} value={range} options={RANGES} onChange={filter("range")} />
      </div>
      <Load q={q}>{(d) => <div data-paged className={`scroll-mt-4 ${q.isPlaceholderData ? "opacity-60" : ""}`}>
        {!d.items.length ? <Empty title={d.total ? t("ไม่มีรายการในหน้านี้", "Nothing on this page") : t("ไม่มีรายการที่ตรงกับตัวกรอง", "Nothing matches")} /> : (
        <TableBox><Table><TableHeader><TableRow><TableHead>{t("เวลา", "Time")}</TableHead><TableHead>{t("ผู้กด", "Decided by")}</TableHead><TableHead>{t("ผล", "Result")}</TableHead><TableHead>{t("งานและขั้น", "Work and stage")}</TableHead><TableHead>{t("ฉบับ", "Version")}</TableHead><TableHead>agent</TableHead></TableRow></TableHeader>
          <TableBody>{d.items.map((h) => <TableRow key={h.serial}>
            <TableCell className="whitespace-nowrap!"><Two top={fmtAt(h.at)} sub={t(`เลขที่ ${h.serial}`, `No. ${h.serial}`)} /></TableCell>
            <TableCell><Two top={h.name} sub={h.roles.join(", ")} /></TableCell>
            <TableCell className="max-w-72"><Two top={h.kind === "approve" ? t("อนุมัติ", "Approved") : t("ขอแก้ไข", "Changes requested")} sub={h.note} /></TableCell>
            <TableCell><Two top={<><Link href={`/gates/${h.gateId}`} className="underline decoration-zinc-300 underline-offset-4">{h.work}</Link> {h.demo && <DemoTag />}</>} sub={stageName(h.stage)} /></TableCell>
            <TableCell className="whitespace-nowrap!"><Two top={h.version} sub={h.code} /></TableCell><TableCell><Pill {...received(h)} /></TableCell>
          </TableRow>)}</TableBody></Table></TableBox>
        )}
        <Pager page={page} size={SIZE} total={d.total} onPage={(n) => setUrl({ page: n })} />
      </div>}</Load>
      {(me.data?.isAuditor || me.data?.isAdmin || projects.data?.some((x) => x.isAdmin)) && <ReviewStats />}
    </>
  );
}
