"use client";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Head, Line, Panel, Pill, useReadOnly } from "@/components/bits";
import { AskAgent, Cmd, CONNECTOR } from "@/components/connector-help";
import { askSync } from "@/lib/agent-ask";
import { api } from "@/lib/api";
import { fmtAt } from "@/lib/format";
import { PHASES, SHORT_PLAN, starved, stageName, type StageInfo } from "@/lib/stages";
import type { ProjectAdmin } from "@/lib/types";
import { t } from "@/lib/i18n";

const phaseName = (phase: string | null) => PHASES.find(([name]) => name.toLowerCase() === phase?.toLowerCase())?.[0] ?? t("อื่น ๆ", "Other");

/** เปิดปิดขั้นของโปรเจกต์ เว็บเก็บค่าไว้ แล้วคำสั่ง plan เขียนลงโปรเจกต์ */
export function StagePlan({ p }: { p: ProjectAdmin }) {
  const ro = useReadOnly();
  const { stages, on: saved } = p.plan, all = stages.map((s) => s.slug), start = saved?.filter((s) => all.includes(s)) ?? all;
  const [edit, setEdit] = useState<string[] | null>(null), qc = useQueryClient();
  const on = new Set(edit ?? start), changed = !saved || on.size !== start.length || start.some((s) => !on.has(s));
  const save = useMutation({ mutationFn: () => api(`/projects/${p.id}/plan`, { method: "PUT", body: { on: all.filter((s) => on.has(s)) } }), onError: (e) => { toast.error(e.message); }, onSuccess: async () => { await qc.invalidateQueries(); setEdit(null); toast.success(t("บันทึกแล้ว", "Saved")); } });
  const flip = (slug: string) => setEdit(all.filter((s) => (s === slug ? !on.has(s) : on.has(s))));
  const names = (slugs: string[]) => slugs.map((s) => stageName(s, stages.find((x) => x.slug === s)?.name)).join(t(" หรือ ", " or "));
  const groups = new Map<string, StageInfo[]>();
  for (const s of stages) groups.set(phaseName(s.phase), [...(groups.get(phaseName(s.phase)) ?? []), s]);
  return <>
    <Panel><Head title={t("เปิดปิดขั้น", "Turn stages on or off")} sub={t("ใช้กับงานที่เริ่มใหม่ งานที่ทำอยู่ใช้แผนเดิม", "Applies to new work. Work in progress keeps its plan")} />
      <div className="flex flex-wrap gap-2 py-3"><BigButton variant="outline" onClick={() => setEdit(all)}>{t("เปิดทุกขั้น", "All stages")}</BigButton>
        {SHORT_PLAN.every((s) => all.includes(s)) && <BigButton variant="outline" onClick={() => setEdit(SHORT_PLAN)}>{t("จบที่ PM กับ BA", "Stop after PM and BA")}</BigButton>}</div>
      {[...groups].map(([name, xs]) => <fieldset key={name} className="border-b py-3"><legend className="float-left w-full font-medium">{name} <span className="font-normal text-muted-foreground">{t(`เปิด ${xs.filter((s) => on.has(s.slug)).length} จาก ${xs.length}`, `${xs.filter((s) => on.has(s.slug)).length} of ${xs.length} on`)}</span></legend>
        <div className="clear-both">{xs.map((s) => { const lost = starved(s, on), org = !on.has(s.slug) && p.org.rules.some((r) => r.stage === s.slug); return (
          <label key={s.slug} className="flex min-h-11 cursor-pointer items-center justify-between gap-4 py-2"><span className={on.has(s.slug) ? "" : "text-muted-foreground"}>{stageName(s.slug, s.name)}
            {lost.length > 0 && <span className="block text-[15px] text-wait">{t(`ต้องใช้เอกสารจาก ${lost.map(names).join(", ")} ซึ่งปิดอยู่`, `Needs documents from ${lost.map(names).join(", ")}, which is off`)}</span>}
            {org && <span className="block text-[15px] text-wait">{t("กฎกลางกำหนดผู้อนุมัติขั้นนี้ไว้ ถ้าปิดจะไม่มีการอนุมัติขั้นนี้", "Organisation rules set approvers for this stage. While it is off nobody approves it")}</span>}</span>
            <input type="checkbox" role="switch" checked={on.has(s.slug)} disabled={save.isPending || ro} onChange={() => flip(s.slug)} className="relative h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full border border-muted-foreground bg-muted transition-colors before:absolute before:top-0.5 before:left-0.5 before:size-[18px] before:rounded-full before:bg-muted-foreground before:transition-transform checked:border-foreground checked:bg-foreground checked:before:translate-x-5 checked:before:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" /></label>); })}</div></fieldset>)}
      <div className="flex flex-wrap items-center gap-3 pt-4"><BigButton disabled={!changed || !on.size || save.isPending} onClick={() => save.mutate()}>{t(`บันทึก เปิด ${on.size} ขั้น`, `Save, ${on.size} on`)}</BigButton>
        {edit && <BigButton variant="outline" disabled={save.isPending} onClick={() => setEdit(null)}>{t("ยกเลิก", "Cancel")}</BigButton>}
        {!on.size && <span className="text-wait">{t("ต้องเปิดอย่างน้อยหนึ่งขั้น", "Turn on at least one stage")}</span>}</div>
    </Panel>
    {saved && <Panel><Head title={t("นำแผนไปใช้", "Put the plan to use")} sub={t(`บันทึกล่าสุด ${fmtAt(p.plan.at)} โดย ${p.plan.by}`, `Last saved ${fmtAt(p.plan.at)} by ${p.plan.by}`)} />
      {p.demo ? <p className="py-2 text-muted-foreground">{t("โปรเจกต์ตัวอย่างไม่ใช้เครื่องจริง", "The sample project does not use real machines")}</p> : <>
        <ol className="grid min-w-0 list-decimal gap-3 py-3 pl-5"><li>{t("ให้ agent ดึงแผนทุกครั้งที่แก้ขั้น แล้ว commit ให้ทีม", "Have the agent get the plan after every change, then commit it for the team")}<AskAgent text={askSync()} label={t("ข้อความดึงของล่าสุด", "the message to get the latest")} command={`node ${CONNECTOR} plan`} /></li>
          <li>{t("เริ่มงานใหม่ในแชตด้วยคำสั่งนี้ ถ้าไม่ใส่ --scope awflow งานจะไม่ใช้แผนนี้", "Start new work in the chat with this. Without --scope awflow the work will not use this plan")}<Cmd text={t('/aidlc --scope awflow "สิ่งที่อยากทำ"', '/aidlc --scope awflow "what you want"')} /></li></ol>
        {p.plan.machines.map((m) => <Line key={m.id} main={m.name}><Pill text={m.current ? t("ใช้แผนล่าสุด", "Up to date") : t("ยังไม่ใช้แผนล่าสุด", "Not up to date")} tone={m.current ? "ok" : "wait"} /></Line>)}</>}
    </Panel>}
  </>;
}
