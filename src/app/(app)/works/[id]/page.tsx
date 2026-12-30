"use client";
import { use } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Tabs, useTab, useUrl } from "@/components/paged";
import { DemoTag, LinkButton, Load, Meta, PageHead } from "@/components/bits";
import { WorkDoc } from "@/components/work-docs";
import { WorkGit } from "@/components/work-git";
import { Out } from "@/components/repos";
import { WorkLog } from "@/components/work-log";
import { WorkLoop } from "@/components/work-loop";
import { WorkTrace } from "@/components/work-trace";
import { WorkUnits } from "@/components/work-units";
import { WorkStages } from "@/components/work-stages";
import { api } from "@/lib/api";
import { fmtAt } from "@/lib/format";
import { requestName } from "@/lib/git-links";
import { toAnswer } from "@/lib/questions";
import type { WorkDetail } from "@/lib/types";
import { t } from "@/lib/i18n";

const TABS = [["stages", t("เอกสาร", "Documents")], ["loop", t("วงรอบ", "Loop")], ["units", t("Unit", "Units")], ["git", t("งานที่ push", "Pushed work")], ["trace", t("ข้อกำหนด", "Requirements")], ["log", t("บันทึก", "Log")]] as const;

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useQuery({ queryKey: ["work", id], queryFn: () => api<WorkDetail>(`/works/${id}`) });
  const [chosen, setTab] = useTab(TABS.map(([k]) => k)), [url] = useUrl(), doc = url.get("doc");
  return (
    <Load q={q}>{(w) => {
      const tabs = TABS.filter(([k]) => (k !== "units" || w.units.length) && (k !== "trace" || w.trace.length)), tab = tabs.some(([k]) => k === chosen) ? chosen : "stages";
      return <>
        <PageHead title={<>{w.label} {w.demo && <DemoTag />}</>} back={{ href: `/projects/${w.projectId}`, label: w.project }}
          sub={<Meta><span>{t("ผ่าน", "Done")}{" "}{w.completed}{" "}{t("จาก", "of")}{" "}{w.planned}{" "}{t("ขั้น", "stages")}</span>{w.owner && <span>{t("เจ้าของงาน", "Owner")}{" "}{w.owner}</span>}{w.responsible && <span>{t("คนดูแล", "Responsible")}{" "}{w.responsible}</span>}<span>{t("ล่าสุด", "Last update")}{" "}{fmtAt(w.lastActivity)}</span><OpenRequests w={w} /></Meta>}
          action={w.gate ? <LinkButton href={`/gates/${w.gate.id}`}>{w.gate.mine ? t("อ่านและตัดสินใจ", "Read and decide") : t("ดูขั้นที่รออนุมัติ", "See what is waiting")}</LinkButton> : w.question && <LinkButton href={`/questions/${w.question.id}`}>{toAnswer(w.question) ? t("ตอบคำถามของ agent", "Answer the agent") : t("ดูคำถามของ agent", "See the agent's question")}</LinkButton>} />
        {w.openQuestions.length > 0 && !w.question && !w.gate && (
          <section className="rounded-sm bg-wait-bg px-4 py-3 text-wait"><h2 className="font-semibold">{t("agent รอคำตอบในแชต", "The agent is waiting for an answer in the chat")}</h2>
            <ul>{w.openQuestions.slice(0, 5).map((x, i) => <li key={i} className="line-clamp-3 whitespace-pre-line">{x}</li>)}</ul>
            <p className="mt-1 text-[15px]">{t("ข้อนี้ตอบจากเว็บไม่ได้ ให้เจ้าของงานตอบในแชต", "This one cannot be answered here. Ask the owner to answer in the chat")}</p></section>
        )}
        <Tabs label={t("มุมมองของงาน", "Work views")} value={tab} onChange={setTab} tabs={tabs} />
        {tab === "stages" ? doc ? <WorkDoc w={w} path={doc} /> : <WorkStages w={w} /> : tab === "loop" ? <WorkLoop w={w} /> : tab === "units" ? <WorkUnits units={w.units} /> : tab === "git" ? <WorkGit w={w} /> : tab === "trace" ? <WorkTrace rows={w.trace} units={w.units} /> : <WorkLog w={w} />}
      </>;
    }}</Load>
  );
}

/** อันเดียวเปิดได้เลย หลายอันไปดูรวมในแท็บ */
function OpenRequests({ w }: { w: WorkDetail }) {
  const open = w.requests.filter((r) => !r.merged);
  if (!open.length) return null;
  if (open.length === 1) return <Out href={open[0].url} quiet>{requestName(open[0].host, open[0].number)}</Out>;
  const name = open.every((r) => r.host === "github") ? "PR" : "MR";
  return <Link href={`/works/${w.id}?tab=git`} className="underline decoration-border underline-offset-3 hover:decoration-current">{t(`${name} ${open.length} รายการ`, `${open.length} ${name}s`)}</Link>;
}
