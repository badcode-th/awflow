"use client";
import { msg } from "@/lib/messages";
import { useState } from "react";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Choose, Empty, Load, PageHead, TableBox, Two } from "@/components/bits";
import { Pager, useUrl } from "@/components/paged";
import { Pick } from "@/components/pick";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { auditDetail, auditTitle, TOPICS } from "@/lib/audit";
import { toCsv } from "@/lib/csv";
import { pageFrom } from "@/lib/pages";
import { bangkokDay, fmtAt } from "@/lib/format";
import type { AuditCheck, AuditItem, AuditPage } from "@/lib/types";
import { t } from "@/lib/i18n";

const SIZE = 50;
const RANGES = [["0", t("วันนี้", "Today")], ["6", t("7 วัน", "7 days")], ["29", t("30 วัน", "30 days")], ["all", t("ทั้งหมด", "All")]] as const;

export default function Page() {
  const [link, setLink] = useUrl(), page = pageFrom(link.get("page"));
  const range = RANGES.find(([v]) => v === link.get("range"))?.[0] ?? "6", actor = link.get("actor") ?? "all", topic = link.get("topic") ?? "all";
  const [saving, setSaving] = useState(false);
  const url = (more: Record<string, string>) => `/audit?${new URLSearchParams({ ...(range !== "all" && { from: bangkokDay(-Number(range)) }), ...(actor !== "all" && { actor }), ...(topic !== "all" && { topic }), ...more })}`;
  const q = useQuery({ queryKey: ["audit", range, actor, topic, page], refetchInterval: false, placeholderData: keepPreviousData, queryFn: () => api<AuditPage>(url({ page: String(page), limit: String(SIZE) })) });
  const check = useMutation({ mutationFn: () => api<AuditCheck>("/audit/verify"), onError: (e) => { toast.error(e.message); } });
  async function save() {
    setSaving(true);
    try {
      const rows: AuditItem[] = [];
      for (let before: number | null = null; ;) {
        const p: AuditPage = await api<AuditPage>(url({ limit: "1000", ...(before && { before: String(before) }) }));
        rows.push(...p.items);
        if (!(before = p.next)) break;
      }
      const href = URL.createObjectURL(new Blob([toCsv([t("เลขที่", "No."), t("เวลา (ISO)", "Time (ISO)"), t("ใคร", "Who"), t("ทำอะไร", "What"), t("รายละเอียด", "Details"), t("โปรเจกต์", "Project"), "IP"], rows.map((a) => [a.id, a.at, msg(a.actor), auditTitle(a), auditDetail(a), a.project ?? "", a.ip ?? ""]))], { type: "text/csv;charset=utf-8" }));
      Object.assign(document.createElement("a"), { href, download: "audit-log.csv" }).click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch (e) { toast.error((e as Error).message); } finally { setSaving(false); }
  }
  const items = q.data?.items ?? [], actors = q.data?.actors ?? [];
  return (
    <>
      <PageHead title={t("บันทึกตรวจสอบ", "Audit log")} action={<div className="flex flex-wrap gap-3"><BigButton variant="outline" disabled={check.isPending} onClick={() => check.mutate()}>{t("ตรวจว่ามีใครแก้ไหม", "Check for tampering")}</BigButton><BigButton variant="outline" disabled={saving || !items.length} onClick={save}>{t("ดาวน์โหลด CSV", "Download CSV")}</BigButton></div>} />
      {check.data && <p role="status" className={check.data.ok ? "text-ok" : "rounded-sm bg-bad-bg px-4 py-2 text-bad"}>{check.data.ok ? t(`ไม่พบการแก้หรือลบ ตรวจแล้ว ${check.data.checked} รายการ`, `Nothing was changed or deleted. Checked ${check.data.checked} entries`) : t(`บันทึกถูกแก้หรือลบ เริ่มที่รายการ ${check.data.brokenAt ?? "ล่าสุด"}`, `The log was changed or deleted, starting at entry ${check.data.brokenAt ?? "latest"}`)}</p>}
      <div className="grid gap-3 sm:flex sm:flex-wrap">
        <Choose label={t("ช่วงเวลา", "Period")} value={range} options={RANGES} onChange={(v) => setLink({ range: v === "6" ? null : v, page: null })} />
        <Pick className="sm:w-56" label={t("ใคร", "Who")} value={actor} options={[{ id: "all", name: t("ทุกคน", "Everyone") }, ...actors.map((a) => ({ id: a.id, name: msg(a.name), sub: a.username ?? undefined }))]} onChange={(v) => setLink({ actor: v === "all" ? null : v, page: null })} />
        <Pick className="sm:w-56" label={t("เรื่อง", "Topic")} value={topic} options={[{ id: "all", name: t("ทุกเรื่อง", "All topics") }, ...TOPICS.map(([id, name]) => ({ id, name }))]} onChange={(v) => setLink({ topic: v === "all" ? null : v, page: null })} />
      </div>
      <Load q={q}>{(d) => !d.total ? <Empty title={t("ไม่มีรายการในช่วงนี้", "Nothing in this period")} /> : <div data-paged className={`scroll-mt-4 ${q.isPlaceholderData ? "opacity-60" : ""}`}>
        <TableBox><Table><TableHeader><TableRow><TableHead>{t("เวลา", "Time")}</TableHead><TableHead>{t("ใคร", "Who")}</TableHead><TableHead>{t("ทำอะไร", "What")}</TableHead><TableHead>{t("โปรเจกต์", "Project")}</TableHead></TableRow></TableHeader>
          <TableBody>{items.map((a) => <TableRow key={a.id}>
            <TableCell className="whitespace-nowrap!">{fmtAt(a.at)}</TableCell><TableCell><Two top={<span className="font-normal">{msg(a.actor)}</span>} sub={a.ip} /></TableCell>
            <TableCell className="min-w-40 wrap-anywhere"><Two top={auditTitle(a)} sub={auditDetail(a)} /></TableCell><TableCell>{a.project}</TableCell>
          </TableRow>)}</TableBody></Table></TableBox>
        <Pager page={page} size={SIZE} total={d.total} onPage={(n) => setLink({ page: n })} />
      </div>}</Load>
    </>
  );
}
