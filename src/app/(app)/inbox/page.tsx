"use client";
import { useQuery } from "@tanstack/react-query";
import { Empty, Load, PageHead, Panel } from "@/components/bits";
import { GateList } from "@/components/gate-list";
import { QuestionList } from "@/components/question-list";
import { useProject } from "@/components/shell";
import { api } from "@/lib/api";
import { toAnswer } from "@/lib/questions";
import type { GateItem, QuestionItem } from "@/lib/types";
import { t } from "@/lib/i18n";

export default function Page() {
  const q = useQuery({ queryKey: ["inbox"], queryFn: () => api<GateItem[]>("/inbox") });
  const asked = useQuery({ queryKey: ["questions"], queryFn: () => api<QuestionItem[]>("/questions") });
  const { keep } = useProject();
  return (
    <>
      <PageHead title={t("รออนุมัติ", "Approvals")} />
      <Load q={q}>{(all) => {
        const xs = keep(all), mine = xs.filter((g) => g.mine), rest = xs.filter((g) => !g.mine);
        const qs = keep(asked.data ?? []), answer = qs.filter(toAnswer), waiting = qs.filter((x) => !toAnswer(x));
        return (
          <>
            {mine.length > 0 && <GateList items={mine} />}
            {!mine.length && !answer.length && <Empty title={t("ไม่มีเรื่องรอคุณ", "Nothing is waiting for you")} />}
            {answer.length > 0 && <Panel><h2 className="mb-1 text-lg font-semibold">{t("agent ถาม", "Questions from agents")}</h2><QuestionList items={answer} /></Panel>}
            {rest.length + waiting.length > 0 && <Panel><h2 className="mb-1 text-lg font-semibold">{t("รอคนอื่นหรือรอ agent", "Waiting for others or the agent")}</h2>{rest.length > 0 && <GateList items={rest} />}{waiting.length > 0 && <div className={rest.length ? "-mt-px" : ""}><QuestionList items={waiting} /></div>}</Panel>}
          </>
        );
      }}</Load>
    </>
  );
}
