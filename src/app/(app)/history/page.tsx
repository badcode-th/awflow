"use client";
import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { BigButton, DemoTag, Empty, Load, PageHead, Pill, TableBox, Two } from "@/components/bits";
import { useProject } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { toCsv } from "@/lib/csv";
import { fmtAt } from "@/lib/format";
import { stageName } from "@/lib/stages";
import type { Label } from "@/lib/status";
import type { HistoryItem, ProjectItem } from "@/lib/types";
import { t } from "@/lib/i18n";

const FILTERS = [["all", t("ทั้งหมด", "All")], ["approve", t("อนุมัติ", "Approved")], ["change", t("ขอแก้ไข", "Changes requested")]] as const;
const received = (h: HistoryItem): Label => h.delivery === "confirmed" ? { text: t(`รับแล้ว ${fmtAt(h.confirmedAt)}`, `Received ${fmtAt(h.confirmedAt)}`), tone: "ok" } : h.delivery === "failed" ? { text: t("ส่งไม่สำเร็จ", "Delivery failed"), tone: "bad" }
  : h.delivery === "stale" ? { text: t("ไม่ได้ใช้ผลนี้", "Not used"), tone: "plain" } : h.delivery ? { text: t("ยังไม่ยืนยัน", "Not confirmed"), tone: "plain" } : { text: t("รอบทบาทอื่น", "Waiting for other roles"), tone: "plain" };

export default function Page() {
  const q = useQuery({ queryKey: ["history"], queryFn: () => api<HistoryItem[]>("/history") });
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api<ProjectItem[]>("/projects") });
  const { project } = useProject();
  const [kind, setKind] = useState<(typeof FILTERS)[number][0]>("all");
  const name = projects.data?.find((p) => p.id === project)?.name;
  const xs = (q.data ?? []).filter((h) => (kind === "all" || h.kind === kind) && (!name || h.project === name));
  const save = () => {
    const url = URL.createObjectURL(new Blob([toCsv([t("เลขที่", "No."), t("เวลา (ISO)", "Time (ISO)"), t("ผู้กด", "Decided by"), t("บทบาท", "Role"), t("ผล", "Result"), t("ความเห็น", "Comment"), t("งาน", "Work"), t("โปรเจกต์", "Project"), t("ขั้น", "Stage"), t("ฉบับ", "Version"), t("รหัสฉบับ", "Version code"), t("สถานะการส่ง", "Delivery")],
      xs.map((h) => [h.serial, h.at, h.name, h.roles.join(" / "), h.kind === "approve" ? t("อนุมัติ", "Approved") : t("ขอแก้ไข", "Changes requested"), h.note ?? "", h.work, h.project, stageName(h.stage), h.version, h.code, received(h).text]))], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "approval-history.csv" });
    a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <>
      <PageHead title={t("ประวัติการอนุมัติ", "Approval history")} action={<BigButton variant="outline" disabled={!xs.length} onClick={save} title={t("500 รายการล่าสุด", "Last 500 entries")}>{t("ดาวน์โหลด CSV", "Download CSV")}</BigButton>} />
      <div className="-my-4 flex gap-5">{FILTERS.map(([k, t]) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={cn("min-h-11 px-1 text-muted-foreground md:min-h-9", kind === k && "font-medium text-foreground underline decoration-2 underline-offset-8")}>{t}</button>)}</div>
      <Load q={q}>{() => !xs.length ? <Empty title={t("ยังไม่มีรายการ", "Nothing yet")} /> : (
        <TableBox><Table><TableHeader><TableRow><TableHead>{t("เวลา", "Time")}</TableHead><TableHead>{t("ผู้กด", "Decided by")}</TableHead><TableHead>{t("ผล", "Result")}</TableHead><TableHead>{t("งานและขั้น", "Work and stage")}</TableHead><TableHead>{t("ฉบับ", "Version")}</TableHead><TableHead>agent</TableHead></TableRow></TableHeader>
          <TableBody>{xs.map((h) => <TableRow key={h.serial}>
            <TableCell className="whitespace-nowrap!"><Two top={fmtAt(h.at)} sub={t(`เลขที่ ${h.serial}`, `No. ${h.serial}`)} /></TableCell>
            <TableCell><Two top={h.name} sub={h.roles.join(", ")} /></TableCell>
            <TableCell className="max-w-72"><Two top={h.kind === "approve" ? t("อนุมัติ", "Approved") : t("ขอแก้ไข", "Changes requested")} sub={h.note} /></TableCell>
            <TableCell><Two top={<><Link href={`/gates/${h.gateId}`} className="underline decoration-zinc-300 underline-offset-4">{h.work}</Link> {h.demo && <DemoTag />}</>} sub={stageName(h.stage)} /></TableCell>
            <TableCell className="whitespace-nowrap!"><Two top={h.version} sub={h.code} /></TableCell><TableCell><Pill {...received(h)} /></TableCell>
          </TableRow>)}</TableBody></Table></TableBox>
      )}</Load>
    </>
  );
}
