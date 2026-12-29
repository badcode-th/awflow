"use client";
import { use, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { DemoTag, LinkButton, Load, Meta, PageHead } from "@/components/bits";
import { WorkLog } from "@/components/work-log";
import { WorkLoop } from "@/components/work-loop";
import { WorkTrace } from "@/components/work-trace";
import { WorkUnits } from "@/components/work-units";
import { WorkStages } from "@/components/work-stages";
import { api } from "@/lib/api";
import { fmtAt } from "@/lib/format";
import { toAnswer } from "@/lib/questions";
import type { WorkDetail } from "@/lib/types";
import { t } from "@/lib/i18n";

const TABS = [["stages", t("เอกสาร", "Documents")], ["loop", t("วงรอบ", "Loop")], ["units", t("Unit", "Units")], ["trace", t("ข้อกำหนด", "Requirements")], ["log", t("บันทึก", "Log")]] as const;

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useQuery({ queryKey: ["work", id], queryFn: () => api<WorkDetail>(`/works/${id}`) });
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("stages");
  return (
    <Load q={q}>{(w) => (
      <>
        <PageHead title={<>{w.label} {w.demo && <DemoTag />}</>} back={{ href: "/projects", label: w.project }}
          sub={<Meta><span>{t("ผ่าน", "Done")}{" "}{w.completed}{" "}{t("จาก", "of")}{" "}{w.planned}{" "}{t("ขั้น", "stages")}</span>{w.owner && <span>{t("เจ้าของงาน", "Owner")}{" "}{w.owner}</span>}{w.responsible && <span>{t("คนดูแล", "Responsible")}{" "}{w.responsible}</span>}<span>{t("ล่าสุด", "Last update")}{" "}{fmtAt(w.lastActivity)}</span></Meta>}
          action={w.gate ? <LinkButton href={`/gates/${w.gate.id}`}>{w.gate.mine ? t("อ่านและตัดสินใจ", "Read and decide") : t("ดูขั้นที่รออนุมัติ", "See what is waiting")}</LinkButton> : w.question && <LinkButton href={`/questions/${w.question.id}`}>{toAnswer(w.question) ? t("ตอบคำถามของ agent", "Answer the agent") : t("ดูคำถามของ agent", "See the agent's question")}</LinkButton>} />
        {w.openQuestions.length > 0 && !w.question && !w.gate && (
          <section className="rounded-sm bg-wait-bg px-4 py-3 text-wait"><h2 className="font-semibold">{t("agent รอคำตอบในแชต", "The agent is waiting for an answer in the chat")}</h2>
            <ul>{w.openQuestions.slice(0, 5).map((x, i) => <li key={i} className="line-clamp-3 whitespace-pre-line">{x}</li>)}</ul>
            <p className="mt-1 text-[15px]">{t("ข้อนี้ตอบจากเว็บไม่ได้ ให้เจ้าของงานตอบในแชต", "This one cannot be answered here. Ask the owner to answer in the chat")}</p></section>
        )}
        <div role="tablist" aria-label={t("มุมมองของงาน", "Work views")} className="flex overflow-x-auto border-b">
          {TABS.filter(([k]) => (k !== "units" || w.units.length) && (k !== "trace" || w.trace.length)).map(([k, t]) => <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)} className={cn("-mb-px mr-5 min-h-11 border-b-2 border-transparent whitespace-nowrap text-muted-foreground hover:text-foreground", tab === k && "border-foreground font-medium text-foreground")}>{t}</button>)}
        </div>
        {tab === "stages" ? <WorkStages w={w} /> : tab === "loop" ? <WorkLoop w={w} /> : tab === "units" ? <WorkUnits units={w.units} /> : tab === "trace" ? <WorkTrace rows={w.trace} units={w.units} /> : <WorkLog w={w} />}
      </>
    )}</Load>
  );
}
