"use client";
import { use, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { DemoTag, LinkButton, Load, Meta, PageHead } from "@/components/bits";
import { WorkLog } from "@/components/work-log";
import { WorkLoop } from "@/components/work-loop";
import { WorkStages } from "@/components/work-stages";
import { api } from "@/lib/api";
import { fmtAt } from "@/lib/format";
import { toAnswer } from "@/lib/questions";
import type { WorkDetail } from "@/lib/types";

const TABS = [["stages", "เอกสาร"], ["loop", "วงรอบ"], ["log", "บันทึก"]] as const;

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useQuery({ queryKey: ["work", id], queryFn: () => api<WorkDetail>(`/works/${id}`) });
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("stages");
  return (
    <Load q={q}>{(w) => (
      <>
        <PageHead title={<>{w.label} {w.demo && <DemoTag />}</>} back={{ href: "/projects", label: w.project }}
          sub={<Meta><span>ผ่าน {w.completed} จาก {w.planned} ขั้น</span>{w.owner && <span>เจ้าของงาน {w.owner}</span>}<span>ล่าสุด {fmtAt(w.lastActivity)}</span></Meta>}
          action={w.gate ? <LinkButton href={`/gates/${w.gate.id}`}>{w.gate.mine ? "อ่านและตัดสินใจ" : "ดูขั้นที่รออนุมัติ"}</LinkButton> : w.question && <LinkButton href={`/questions/${w.question.id}`}>{toAnswer(w.question) ? "ตอบคำถามของ agent" : "ดูคำถามของ agent"}</LinkButton>} />
        {w.openQuestions.length > 0 && !w.question && !w.gate && (
          <section className="rounded-sm bg-wait-bg px-4 py-3 text-wait"><h2 className="font-semibold">agent รอคำตอบในแชต</h2>
            <ul>{w.openQuestions.slice(0, 5).map((x, i) => <li key={i} className="line-clamp-3 whitespace-pre-line">{x}</li>)}</ul>
            <p className="mt-1 text-[15px]">ข้อนี้ตอบจากเว็บไม่ได้ ให้เจ้าของงานตอบในแชต</p></section>
        )}
        <div role="tablist" aria-label="มุมมองของงาน" className="flex overflow-x-auto border-b">
          {TABS.map(([k, t]) => <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)} className={cn("-mb-px mr-5 min-h-11 border-b-2 border-transparent whitespace-nowrap text-muted-foreground hover:text-foreground", tab === k && "border-foreground font-medium text-foreground")}>{t}</button>)}
        </div>
        {tab === "stages" ? <WorkStages w={w} /> : tab === "loop" ? <WorkLoop w={w} /> : <WorkLog w={w} />}
      </>
    )}</Load>
  );
}
