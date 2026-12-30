"use client";
import { useQuery } from "@tanstack/react-query";
import { Empty, LinkButton, Load, PageHead, Panel } from "@/components/bits";
import { FirstRun } from "@/components/first-run";
import { GateRow } from "@/components/gate-list";
import { Paged, UrlFind, useUrl } from "@/components/paged";
import { QuestionRow } from "@/components/question-list";
import { Stuck } from "@/components/stuck";
import { useProject } from "@/components/shell";
import { api } from "@/lib/api";
import { t } from "@/lib/i18n";
import { matches } from "@/lib/pick";
import { questionName } from "@/lib/questions";
import { gateName } from "@/lib/stages";
import type { GateItem, ProjectItem, QuestionItem } from "@/lib/types";
import { waitingItems, type Waiting } from "@/lib/waiting";

const words = (x: Waiting) => x.gate ? `${gateName(x.gate)} ${x.gate.work} ${x.gate.project}` : `${questionName(x.question.type)} ${x.question.work} ${x.question.project}`;
const Rows = ({ items }: { items: Waiting[] }) => <ul className="divide-y border-y">{items.map((x) => x.gate ? <GateRow key={x.id} g={x.gate} /> : <QuestionRow key={x.id} q={x.question} />)}</ul>;

/** งานของฉัน: เรื่องรอคุณอยู่บน เรื่องรอคนอื่นอยู่ล่าง */
export default function Page() {
  const gates = useQuery({ queryKey: ["inbox"], queryFn: () => api<GateItem[]>("/inbox") });
  const asked = useQuery({ queryKey: ["questions"], queryFn: () => api<QuestionItem[]>("/questions") });
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api<ProjectItem[]>("/projects") });
  const { project, keep } = useProject(), [url] = useUrl(), find = url.get("q") ?? "";
  if (projects.data && !projects.data.length) return <FirstRun />;
  // โปรเจกต์ที่ยังไม่มีงานและยังไม่มีเครื่องส่งรายการ repo มา: บอกขั้นต่อไปแทนหน้าว่าง
  const bare = projects.data?.find((p) => p.isAdmin && !p.demo && !p.works.length && !p.repos && (!project || p.id === project));
  return (
    <Load q={gates}>{(allGates) => <Load q={asked}>{(allAsked) => {
      const all = waitingItems(keep(allGates), keep(allAsked));
      const waiting = all.filter((x) => x.mine).length;
      const shown = all.filter((x) => matches(words(x), find)), mine = shown.filter((x) => x.mine), others = shown.filter((x) => !x.mine);
      return (
        <>
          <PageHead title={waiting ? t(`มี ${waiting} เรื่องรอคุณ`, `${waiting} waiting for you`) : t("ไม่มีเรื่องรอคุณ", "Nothing is waiting for you")} />
          <Stuck />
          {!all.length && bare && <div className="grid justify-items-start gap-3"><p className="text-muted-foreground">{t(`${bare.name} ยังไม่มีเครื่องส่งงานเข้ามา`, `No machine has sent work to ${bare.name} yet`)}</p><LinkButton href={`/settings/${bare.id}/machine`}>{t("เพิ่มเครื่อง", "Add machine")}</LinkButton></div>}
          {(all.length > 8 || find) && <UrlFind label={t("ค้นหางาน ขั้น หรือโปรเจกต์", "Search work, stage or project")} />}
          {find && !shown.length && <Empty title={t("ไม่พบรายการที่ค้นหา", "Nothing found")} />}
          {mine.length > 0 && <Paged key={`mine${find}`} items={mine} param="page">{(rows) => <Rows items={rows} />}</Paged>}
          {others.length > 0 && <Panel><h2 className="mb-1 text-lg font-semibold">{t("รอคนอื่นหรือ agent", "Waiting for others or the agent")}</h2><Paged key={`others${find}`} items={others}>{(rows) => <Rows items={rows} />}</Paged></Panel>}
        </>
      );
    }}</Load>}</Load>
  );
}
