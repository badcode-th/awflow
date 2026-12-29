"use client";
import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bar, DemoTag, Empty, LinkButton, Load, PageHead, Panel, Pill, Two } from "@/components/bits";
import { FirstRun, useMe } from "@/components/first-run";
import { useProject } from "@/components/shell";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { fmtAt } from "@/lib/format";
import { workLabel } from "@/lib/status";
import type { ProjectItem } from "@/lib/types";
import { t } from "@/lib/i18n";

export default function Page() {
  const q = useQuery({ queryKey: ["projects"], queryFn: () => api<ProjectItem[]>("/projects") });
  const me = useMe(), { project } = useProject();
  const [find, setFind] = useState("");
  const hit = (s: string) => s.toLowerCase().includes(find.trim().toLowerCase());
  return (
    <>
      <PageHead title={t("โปรเจกต์", "Projects")} action={me.data?.isAdmin && <LinkButton href="/projects/new">{t("เพิ่มโปรเจกต์", "Add project")}</LinkButton>} />
      <Load q={q}>{(all) => {
        if (!all.length) return <FirstRun />;
        const ps = all.filter((p) => !project || p.id === project).map((p) => ({ ...p, shown: hit(p.name) ? p.works : p.works.filter((w) => hit(w.label)) })).filter((p) => hit(p.name) || p.shown.length);
        return (
          <>
            <Input value={find} onChange={(e) => setFind(e.target.value)} placeholder={t("ค้นหา", "Search")} aria-label={t("ค้นหาโปรเจกต์หรืองาน", "Search projects or work")} className="h-11 max-w-sm text-base md:h-10" />
            {!ps.length && <Empty title={t("ไม่พบรายการที่ค้นหา", "Nothing found")} />}
            {ps.map((p) => (
              <Panel key={p.id}>
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="text-lg font-semibold">{p.name}</h2>{p.demo && <DemoTag />}
                  <Link href={`/docs/${p.id}`} className="ml-auto text-[15px] underline underline-offset-3">{t("เอกสาร", "Documents")}</Link>
                  {p.isAdmin && <Link href={`/settings/${p.id}`} className="text-[15px] underline underline-offset-3">{t("สิทธิ์และเครื่อง", "Access and machines")}</Link>}
                </div>
                {!p.works.length && <p className="mt-2 text-muted-foreground">{t("ยังไม่มีงาน เพิ่มเครื่องที่มีโฟลเดอร์ aidlc ก่อน", "No work yet. Add a machine that has an aidlc folder first")}</p>}
                {p.shown.length > 0 && <ul className="mt-1 divide-y border-y">{p.shown.map((w) => (
                  <li key={w.id} className="relative grid items-center gap-x-6 gap-y-1 py-3 hover:bg-muted md:grid-cols-[2fr_1fr_1.2fr]">
                    <Two top={<Link href={`/works/${w.id}`} className="after:absolute after:inset-0">{w.label}</Link>} sub={t(`${w.owner ? `${w.owner}, ` : ""}ล่าสุด ${fmtAt(w.lastActivity)}`, `${w.owner ? `${w.owner}, ` : ""}last update ${fmtAt(w.lastActivity)}`)} />
                    <Bar done={w.completed} total={w.planned} />
                    <div><Pill {...workLabel(w)} /></div>
                  </li>
                ))}</ul>}
              </Panel>
            ))}
          </>
        );
      }}</Load>
    </>
  );
}
