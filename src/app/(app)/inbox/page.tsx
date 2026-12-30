"use client";
import { useQuery } from "@tanstack/react-query";
import { Empty, Load, PageHead, Panel } from "@/components/bits";
import { GateList } from "@/components/gate-list";
import { Paged, Tabs, UrlFind, useTab, useUrl } from "@/components/paged";
import { QuestionList } from "@/components/question-list";
import { useProject } from "@/components/shell";
import { api } from "@/lib/api";
import { matches } from "@/lib/pick";
import { questionName, toAnswer } from "@/lib/questions";
import { gateName } from "@/lib/stages";
import type { GateItem, QuestionItem } from "@/lib/types";
import { t } from "@/lib/i18n";

/** เรียงจากเรื่องที่รอนานที่สุด แยกเรื่องของฉันออกจากเรื่องที่รอคนอื่น */
export default function Page() {
  const q = useQuery({ queryKey: ["inbox"], queryFn: () => api<GateItem[]>("/inbox") });
  const asked = useQuery({ queryKey: ["questions"], queryFn: () => api<QuestionItem[]>("/questions") });
  const { keep } = useProject(), [url] = useUrl(), [tab, setTab] = useTab(["mine", "others"]), find = url.get("q") ?? "";
  return (
    <>
      <PageHead title={t("รออนุมัติ", "Approvals")} />
      <Load q={q}>{(all) => {
        const gates = keep(all), questions = keep(asked.data ?? []), mine = tab === "mine";
        const count = (m: boolean) => gates.filter((g) => g.mine === m).length + questions.filter((x) => toAnswer(x) === m).length;
        const gs = gates.filter((g) => g.mine === mine && matches(`${gateName(g)} ${g.work} ${g.project}`, find)), qs = questions.filter((x) => toAnswer(x) === mine && matches(`${questionName(x.type)} ${x.work} ${x.project}`, find));
        return (
          <>
            <Tabs label={t("รอใคร", "Waiting for")} value={tab} onChange={setTab} tabs={[["mine", t("รอคุณ", "You"), count(true)], ["others", t("รอคนอื่นหรือ agent", "Others or the agent"), count(false)]]} />
            {(count(mine) > 8 || find) && <UrlFind key={tab} label={t("ค้นหางาน ขั้น หรือโปรเจกต์", "Search work, stage or project")} />}
            {!gs.length && !qs.length && <Empty title={find ? t("ไม่พบรายการที่ค้นหา", "Nothing found") : mine ? t("ไม่มีเรื่องรอคุณ", "Nothing is waiting for you") : t("ไม่มีเรื่องที่รอคนอื่น", "Nothing is waiting for others")} />}
            {gs.length > 0 && <Panel><h2 className="mb-1 text-lg font-semibold">{t("เอกสารที่รออนุมัติ", "Documents to approve")}</h2><Paged items={gs} param="page">{(rows) => <GateList items={rows} />}</Paged></Panel>}
            {qs.length > 0 && <Panel><h2 className="mb-1 text-lg font-semibold">{t("agent ถาม", "Questions from agents")}</h2><Paged key={`${tab}${find}`} items={qs}>{(rows) => <QuestionList items={rows} />}</Paged></Panel>}
          </>
        );
      }}</Load>
    </>
  );
}
