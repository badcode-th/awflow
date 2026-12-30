"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { DemoTag, Empty, LinkButton, Load, PageHead, Panel } from "@/components/bits";
import { FirstRun, useMe } from "@/components/first-run";
import { Paged, UrlFind, useUrl } from "@/components/paged";
import { RepoLine } from "@/components/repos";
import { useProject } from "@/components/shell";
import { WorkRows } from "@/components/work-rows";
import { api } from "@/lib/api";
import { matches } from "@/lib/pick";
import type { ProjectItem } from "@/lib/types";
import { t } from "@/lib/i18n";

const FEW = 3;
export default function Page() {
  const q = useQuery({ queryKey: ["projects"], queryFn: () => api<ProjectItem[]>("/projects") });
  const me = useMe(), { project } = useProject(), [url] = useUrl(), find = url.get("q") ?? "";
  return (
    <>
      <PageHead title={t("โปรเจกต์", "Projects")} action={<div className="flex flex-wrap gap-2"><LinkButton variant="outline" href="/history">{t("ประวัติการอนุมัติ", "Approval history")}</LinkButton>{me.data?.isAdmin && <LinkButton href="/projects/new">{t("เพิ่มโปรเจกต์", "Add project")}</LinkButton>}</div>} />
      <Load q={q}>{(all) => {
        if (!all.length) return <FirstRun />;
        const ps = all.filter((p) => !project || p.id === project).map((p) => ({ ...p, shown: matches(p.name, find) ? p.works : p.works.filter((w) => matches(`${p.name} ${w.label}`, find)) })).filter((p) => matches(p.name, find) || p.shown.length);
        return (
          <>
            <UrlFind label={t("ค้นหาโปรเจกต์หรืองาน", "Search projects or work")} />
            {!ps.length && <Empty title={t("ไม่พบรายการที่ค้นหา", "Nothing found")} />}
            <Paged items={ps} size={10} param="page">{(rows) => <div className="grid gap-8">{rows.map((p) => (
              <Panel key={p.id}>
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="text-lg font-semibold"><Link href={`/projects/${p.id}`} className="hover:underline">{p.name}</Link></h2>{p.demo && <DemoTag />}
                  <Link href={`/docs/${p.id}`} className="ml-auto text-[15px] underline underline-offset-3">{t("เอกสาร", "Documents")}</Link>
                  {p.isAdmin && <Link href={`/settings/${p.id}`} className="text-[15px] underline underline-offset-3">{t("ตั้งค่าโปรเจกต์", "Project settings")}</Link>}
                </div>
                <RepoLine id={p.id} repos={p.repos} />
                {!p.works.length && <p className="mt-2 text-muted-foreground">{t("ยังไม่มีงาน", "No work yet")}{p.isAdmin && !p.demo && <> <Link href={`/settings/${p.id}/machine`} className="text-foreground underline underline-offset-3">{t("เพิ่มเครื่องและตั้งค่า agent", "Add a machine and set up the agent")}</Link></>}</p>}
                {p.shown.length > 0 && <WorkRows works={p.shown.slice(0, FEW)} />}
                {p.shown.length > FEW && <Link href={`/projects/${p.id}${find && !matches(p.name, find) ? `?${new URLSearchParams({ q: find })}` : ""}`} className="inline-flex min-h-11 items-center underline underline-offset-3">{t(`ดูทั้งหมด ${p.shown.length} งาน`, `See all ${p.shown.length}`)}</Link>}
              </Panel>
            ))}</div>}</Paged>
          </>
        );
      }}</Load>
    </>
  );
}
