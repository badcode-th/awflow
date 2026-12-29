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

const FILTERS = [["all", "ทั้งหมด"], ["approve", "อนุมัติ"], ["change", "ขอแก้ไข"]] as const;
const received = (h: HistoryItem): Label => h.delivery === "confirmed" ? { text: `รับแล้ว ${fmtAt(h.confirmedAt)}`, tone: "ok" } : h.delivery === "failed" ? { text: "ส่งไม่สำเร็จ", tone: "bad" }
  : h.delivery === "stale" ? { text: "ไม่ได้ใช้ผลนี้", tone: "plain" } : h.delivery ? { text: "ยังไม่ยืนยัน", tone: "plain" } : { text: "รอบทบาทอื่น", tone: "plain" };

export default function Page() {
  const q = useQuery({ queryKey: ["history"], queryFn: () => api<HistoryItem[]>("/history") });
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api<ProjectItem[]>("/projects") });
  const { project } = useProject();
  const [kind, setKind] = useState<(typeof FILTERS)[number][0]>("all");
  const name = projects.data?.find((p) => p.id === project)?.name;
  const xs = (q.data ?? []).filter((h) => (kind === "all" || h.kind === kind) && (!name || h.project === name));
  const save = () => {
    const url = URL.createObjectURL(new Blob([toCsv(["เลขที่", "เวลา (ISO)", "ผู้กด", "บทบาท", "ผล", "ความเห็น", "งาน", "โปรเจกต์", "ขั้น", "ฉบับ", "รหัสฉบับ", "สถานะการส่ง"],
      xs.map((h) => [h.serial, h.at, h.name, h.roles.join(" / "), h.kind === "approve" ? "อนุมัติ" : "ขอแก้ไข", h.note ?? "", h.work, h.project, stageName(h.stage), h.version, h.code, received(h).text]))], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "approval-history.csv" });
    a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <>
      <PageHead title="ประวัติการอนุมัติ" action={<BigButton variant="outline" disabled={!xs.length} onClick={save} title="500 รายการล่าสุด">ดาวน์โหลด CSV</BigButton>} />
      <div className="-my-4 flex gap-5">{FILTERS.map(([k, t]) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={cn("min-h-11 px-1 text-muted-foreground md:min-h-9", kind === k && "font-medium text-foreground underline decoration-2 underline-offset-8")}>{t}</button>)}</div>
      <Load q={q}>{() => !xs.length ? <Empty title="ยังไม่มีรายการ" /> : (
        <TableBox><Table><TableHeader><TableRow><TableHead>เวลา</TableHead><TableHead>ผู้กด</TableHead><TableHead>ผล</TableHead><TableHead>งานและขั้น</TableHead><TableHead>ฉบับ</TableHead><TableHead>agent</TableHead></TableRow></TableHeader>
          <TableBody>{xs.map((h) => <TableRow key={h.serial}>
            <TableCell className="whitespace-nowrap!"><Two top={fmtAt(h.at)} sub={`เลขที่ ${h.serial}`} /></TableCell>
            <TableCell><Two top={h.name} sub={h.roles.join(", ")} /></TableCell>
            <TableCell className="max-w-72"><Two top={h.kind === "approve" ? "อนุมัติ" : "ขอแก้ไข"} sub={h.note} /></TableCell>
            <TableCell><Two top={<><Link href={`/gates/${h.gateId}`} className="underline decoration-zinc-300 underline-offset-4">{h.work}</Link> {h.demo && <DemoTag />}</>} sub={stageName(h.stage)} /></TableCell>
            <TableCell className="whitespace-nowrap!"><Two top={h.version} sub={h.code} /></TableCell><TableCell><Pill {...received(h)} /></TableCell>
          </TableRow>)}</TableBody></Table></TableBox>
      )}</Load>
    </>
  );
}
