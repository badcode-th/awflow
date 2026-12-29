"use client";
import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Choose, Empty, Load, PageHead, TableBox, Two } from "@/components/bits";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { auditDetail, auditTitle, TOPICS } from "@/lib/audit";
import { toCsv } from "@/lib/csv";
import { bangkokDay, fmtAt } from "@/lib/format";
import type { AuditItem, AuditPage } from "@/lib/types";

const RANGES = [["0", "วันนี้"], ["6", "7 วัน"], ["29", "30 วัน"], ["all", "ทั้งหมด"]] as const;

export default function Page() {
  const [range, setRange] = useState("6"), [actor, setActor] = useState("all"), [topic, setTopic] = useState("all");
  const [saving, setSaving] = useState(false);
  const url = (more: Record<string, string>) => `/audit?${new URLSearchParams({ ...(range !== "all" && { from: bangkokDay(-Number(range)) }), ...(actor !== "all" && { actor }), ...(topic !== "all" && { topic }), ...more })}`;
  const q = useInfiniteQuery({
    queryKey: ["audit", range, actor, topic], refetchInterval: false, initialPageParam: null as number | null,
    queryFn: ({ pageParam }) => api<AuditPage>(url(pageParam ? { before: String(pageParam) } : {})), getNextPageParam: (p) => p.next,
  });
  async function save() {
    setSaving(true);
    try {
      const rows: AuditItem[] = [];
      for (let before: number | null = null; ;) {
        const p: AuditPage = await api<AuditPage>(url({ limit: "1000", ...(before && { before: String(before) }) }));
        rows.push(...p.items);
        if (!(before = p.next)) break;
      }
      const href = URL.createObjectURL(new Blob([toCsv(["เลขที่", "เวลา (ISO)", "ใคร", "ทำอะไร", "รายละเอียด", "โปรเจกต์", "IP"], rows.map((a) => [a.id, a.at, a.actor, auditTitle(a), auditDetail(a), a.project ?? "", a.ip ?? ""]))], { type: "text/csv;charset=utf-8" }));
      Object.assign(document.createElement("a"), { href, download: "audit-log.csv" }).click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch (e) { toast.error((e as Error).message); } finally { setSaving(false); }
  }
  const items = q.data?.pages.flatMap((p) => p.items) ?? [], actors = q.data?.pages[0]?.actors ?? [];
  return (
    <>
      <PageHead title="บันทึกตรวจสอบ" action={<BigButton variant="outline" disabled={saving || !items.length} onClick={save}>ดาวน์โหลด CSV</BigButton>} />
      <div className="grid gap-3 sm:flex sm:flex-wrap">
        <Choose label="ช่วงเวลา" value={range} options={RANGES} onChange={setRange} />
        <Choose label="ใคร" value={actor} options={[["all", "ทุกคน"], ...actors.map((a) => [a.id, a.name] as const)]} onChange={setActor} />
        <Choose label="เรื่อง" value={topic} options={[["all", "ทุกเรื่อง"], ...TOPICS]} onChange={setTopic} />
      </div>
      <Load q={q}>{() => !items.length ? <Empty title="ไม่มีรายการในช่วงนี้" /> : <>
        <TableBox><Table><TableHeader><TableRow><TableHead>เวลา</TableHead><TableHead>ใคร</TableHead><TableHead>ทำอะไร</TableHead><TableHead>โปรเจกต์</TableHead></TableRow></TableHeader>
          <TableBody>{items.map((a) => <TableRow key={a.id}>
            <TableCell className="whitespace-nowrap!">{fmtAt(a.at)}</TableCell><TableCell><Two top={<span className="font-normal">{a.actor}</span>} sub={a.ip} /></TableCell>
            <TableCell className="min-w-40 wrap-anywhere"><Two top={auditTitle(a)} sub={auditDetail(a)} /></TableCell><TableCell>{a.project}</TableCell>
          </TableRow>)}</TableBody></Table></TableBox>
        {q.hasNextPage && <BigButton variant="outline" className="justify-self-start self-start" disabled={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>ดูเพิ่ม</BigButton>}
      </>}</Load>
    </>
  );
}
