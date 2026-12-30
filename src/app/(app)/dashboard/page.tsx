"use client";
import { useQuery } from "@tanstack/react-query";
import { Empty, Load, PageHead, Panel } from "@/components/bits";
import { GateRow } from "@/components/gate-list";
import { QuestionRow } from "@/components/question-list";
import { ReviewStats } from "@/components/review-stats";
import { useProject } from "@/components/shell";
import { api } from "@/lib/api";
import { hours } from "@/lib/format";
import { t } from "@/lib/i18n";
import type { GateItem, Overview, QuestionItem } from "@/lib/types";

const DAY = 24 * 36e5, TOP = 10;
type Row = { at: string } & ({ gate: GateItem } | { question: QuestionItem });

/** หน้าของหัวหน้า ตอนนี้มีอะไรค้าง นานแค่ไหน และติดที่บทบาทไหน */
export default function Page() {
  const { project } = useProject();
  const q = useQuery({ queryKey: ["overview", project], queryFn: () => api<Overview>(`/overview${project ? `?project=${project}` : ""}`), refetchInterval: 15_000 });
  return (
    <>
      <PageHead title={t("ภาพรวม", "Overview")} sub={t("เรื่องที่ทีมยังค้างอยู่", "What the team has not dealt with yet")} />
      <Load q={q}>{(d) => <Body d={d} now={q.dataUpdatedAt} />}</Load>
      <ReviewStats />
    </>
  );
}

function Body({ d, now }: { d: Overview; now: number }) {
  // มีโปรเจกต์จริงแล้ว ไม่เอาข้อมูลตัวอย่างมาปน
  const real = [...d.gates, ...d.questions, ...d.works].some((x) => !x.demo), keep = (x: { demo: boolean }) => !real || !x.demo;
  const gates = d.gates.filter((g) => keep(g) && !g.closedAt && (!g.delivery || g.delivery.status === "failed"));
  const questions = d.questions.filter((x) => keep(x) && !x.closedAt && (!x.answer || x.answer.status === "failed"));
  const rows: Row[] = [...gates.map((gate) => ({ at: gate.openedAt, gate })), ...questions.map((question) => ({ at: question.askedAt, question }))].sort((a, b) => a.at.localeCompare(b.at));
  const old = rows.filter((r) => now - Date.parse(r.at) >= DAY).length;
  const failed = gates.filter((g) => g.delivery?.status === "failed").length + questions.filter((x) => x.answer?.status === "failed").length;
  return (
    <>
      <dl className="grid grid-cols-3 gap-3">
        <Stat label={t("ค้างอยู่", "Waiting")} value={rows.length} />
        <Stat label={t("เกิน 24 ชม.", "Over 24 h")} value={old} warn={old > 0} />
        <Stat label={t("ส่งไม่ถึง agent", "Did not reach agent")} value={failed} warn={failed > 0} />
      </dl>
      <Panel>
        <h2 className="mb-2 text-lg font-semibold">{t("รอนานที่สุด", "Waiting longest")}</h2>
        {!rows.length ? <Empty title={t("ไม่มีเรื่องค้าง", "Nothing is waiting")} />
          : <ul className="divide-y border-y">{rows.slice(0, TOP).map((r) => ("gate" in r ? <GateRow key={r.gate.id} g={r.gate} /> : <QuestionRow key={r.question.id} q={r.question} />))}</ul>}
        {rows.length > TOP && <p className="mt-2 text-muted-foreground">{t(`และอีก ${rows.length - TOP} เรื่อง`, `and ${rows.length - TOP} more`)}</p>}
      </Panel>
      <Speed s={d.speed} />
    </>
  );
}

const span = (seconds: number) => (seconds < 60 ? t(`${Math.round(seconds)} วินาที`, `${Math.round(seconds)} s`) : hours(seconds / 3600));

function Speed({ s }: { s: Overview["speed"] }) {
  if (!s.sent) return null;
  return (
    <Panel>
      <h2 className="mb-2 text-lg font-semibold">{t("จากกดจนถึง agent ใน 30 วัน", "From click to agent, last 30 days")}</h2>
      <p>{t("ถึงแชตโดยปกติใน", "Usually reaches the chat in")}{" "}<b>{span(s.chatSeconds!)}</b>{t(`, ภายใน 60 วินาที ${s.withinMinute} จาก ${s.sent} ครั้ง`, `, within 60 seconds ${s.withinMinute} of ${s.sent} times`)}</p>
      {s.agentSeconds !== null && <p>{t("agent บันทึกผลโดยปกติใน", "The agent usually records it in")}{" "}<b>{span(s.agentSeconds)}</b></p>}
    </Panel>
  );
}

const Stat = ({ label, value, warn }: { label: string; value: number; warn?: boolean }) => (
  <div className="flex flex-col-reverse justify-end rounded-md border px-4 py-3"><dt className="text-[15px] text-muted-foreground">{label}</dt><dd className={`text-3xl font-semibold ${warn ? "text-bad" : ""}`}>{value}</dd></div>
);
