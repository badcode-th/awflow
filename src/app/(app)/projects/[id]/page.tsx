"use client";
import { use } from "react";
import { useQuery } from "@tanstack/react-query";
import { DemoTag, Empty, LinkButton, Load, PageHead } from "@/components/bits";
import { Paged, Tabs, UrlFind, useTab, useUrl } from "@/components/paged";
import { ContextRepos } from "@/components/context-repos";
import { RepoList } from "@/components/repos";
import { WorkRows } from "@/components/work-rows";
import { api } from "@/lib/api";
import { matches } from "@/lib/pick";
import type { ProjectItem, WorkItem } from "@/lib/types";
import { t } from "@/lib/i18n";

const done = (w: WorkItem) => ["complete", "archived"].includes(w.lifecycle);

/** งานทั้งหมดของโปรเจกต์เดียว */
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useQuery({ queryKey: ["projects"], queryFn: () => api<ProjectItem[]>("/projects") });
  const [url] = useUrl(), [tab, setTab] = useTab(["open", "done", "repos"]), find = url.get("q") ?? "";
  return (
    <Load q={q}>{(all) => {
      const p = all.find((x) => x.id === id);
      if (!p) return <Empty title={t("ไม่พบโปรเจกต์นี้ หรือคุณไม่มีสิทธิ์ดู", "Project not found, or you cannot view it")} />;
      const open = p.works.filter((w) => !done(w)), ended = p.works.filter(done), xs = (tab === "open" ? open : ended).filter((w) => matches(`${p.name} ${w.label} ${w.owner ?? ""}`, find));
      return <>
        <PageHead back={{ href: "/projects", label: t("โปรเจกต์", "Projects") }} title={<>{p.name} {p.demo && <DemoTag />}</>} action={<div className="flex flex-wrap gap-2"><LinkButton variant="outline" href={`/docs/${id}`}>{t("เอกสาร", "Documents")}</LinkButton>{p.isAdmin && <LinkButton variant="outline" href={`/settings/${id}`}>{t("สิทธิ์และเครื่อง", "Access and machines")}</LinkButton>}</div>} />
        <Tabs label={t("สถานะงาน", "Work status")} value={tab} onChange={setTab} tabs={[["open", t("ยังไม่เสร็จ", "Unfinished"), open.length], ["done", t("เสร็จแล้ว", "Finished"), ended.length], ["repos", "Repo", p.repos?.length ?? 0]]} />
        {tab === "repos" ? <><RepoList repos={p.repos} /><ContextRepos projectId={id} canEdit={p.isAdmin} /></> : <><UrlFind key={tab} label={t("ค้นหางานหรือเจ้าของงาน", "Search work or owner")} />
        {!xs.length ? <Empty title={find ? t("ไม่พบรายการที่ค้นหา", "Nothing found") : tab === "open" ? t("ไม่มีงานที่ค้างอยู่", "No unfinished work") : t("ยังไม่มีงานที่เสร็จ", "No finished work yet")} /> : <Paged items={xs} param="page">{(rows) => <WorkRows works={rows} />}</Paged>}</>}
      </>;
    }}</Load>
  );
}
