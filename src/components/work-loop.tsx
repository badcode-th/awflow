import { ArrowDown, ArrowRight } from "lucide-react";
import { Panel, Two } from "@/components/bits";
import { Loop } from "@/components/loop";
import { fmtAt } from "@/lib/format";
import { stageName } from "@/lib/stages";
import { gateLabel } from "@/lib/status";
import type { WorkDetail } from "@/lib/types";
import { t } from "@/lib/i18n";

const STEPS = [{ label: t("agent ทำงาน", "Agent works") }, { label: t("ตรวจอัตโนมัติ", "Automatic checks") }, { label: t("AI อีกตัวตรวจ", "Another AI reviews") }, { label: t("คนอนุมัติ", "A person approves") }];
/** เหตุการณ์ล่าสุดของขั้นบอกว่าอยู่ช่วงไหนของวง */
const STEP_OF: Record<string, number> = {
  STAGE_STARTED: 0, STAGE_REVISING: 0, ARTIFACT_CREATED: 0, ARTIFACT_UPDATED: 0,
  SENSOR_FIRED: 1, SENSOR_PASSED: 1, SENSOR_FAILED: 1, REVIEW_REQUESTED: 2, REVIEW_COMPLETED: 2,
};

export function WorkLoop({ w }: { w: WorkDetail }) {
  const phases = w.phases.filter((p) => p.id !== "initialization")
    .map((p) => ({ ...p, plan: p.stages.filter((s) => s.inPlan && s.state !== "skipped") })).filter((p) => p.plan.length);
  const plan = phases.flatMap((p) => p.plan), here = plan.findIndex((s) => s.slug === w.stage);
  const phase = phases.findIndex((p) => p.plan.some((s) => s.slug === w.stage));
  const prev = plan[here - 1], next = plan[here + 1];
  const events = w.events.filter((e) => e.stage === w.stage);
  const rounds = events.filter((e) => e.type === "GATE_REJECTED").reverse();
  const step = w.gate ? 3 : w.questions ? 0 : STEP_OF[events.find((e) => e.type in STEP_OF)?.type ?? ""] ?? 0;
  // งานย่อยดูจากโฟลเดอร์ construction/<งานย่อย>/<ขั้น>/ ที่มีเอกสารจริงเท่านั้น
  const units = new Map<string, Set<string>>();
  for (const d of w.docs) {
    const m = /\/construction\/([^/]+)\/([^/]+)\/[^/]+$/.exec(d.path);
    if (m && d.stage === m[2]) units.set(m[1], (units.get(m[1]) ?? new Set()).add(m[2]));
  }
  return (
    <div className="grid gap-12">
      {here >= 0 && <Panel>
        <h2 className="text-lg font-semibold">{t("วงของขั้นนี้:", "This stage:")}{" "}{stageName(plan[here].slug, plan[here].name)}</h2>
        <p className="mb-5 text-muted-foreground">{t("วนจนกว่าคนจะกดอนุมัติ แล้วจึงไปขั้นถัดไป", "Repeats until someone approves, then moves on")}</p>
        <div className="flex flex-col items-center gap-3 lg:flex-row lg:gap-5">
          {prev && <><Side top={t("ผ่านมาแล้ว", "Finished")} name={stageName(prev.slug, prev.name)} /><Way /></>}
          <Loop label={t(`รอบ ${rounds.length + 1} ตอนนี้อยู่ที่${STEPS[step].label}`, `Round ${rounds.length + 1}, now at: ${STEPS[step].label}`)} nodes={STEPS} current={step} urgent={!!w.gate?.mine || (!w.gate && w.questions > 0)}
            back={rounds.length ? t(`ขอแก้ไขมาแล้ว ${rounds.length} ครั้ง`, `Changes requested ${rounds.length} times`) : t("ขอแก้ไข กลับไปทำใหม่", "Changes requested, do it again")} backUsed={rounds.length > 0}>
            <p className="text-2xl font-semibold">{t("รอบ", "Round")}{" "}{rounds.length + 1}</p>
            <p className="text-[15px] leading-snug">{w.gate ? gateLabel(w.gate).text : w.questions ? t("agent รอคำตอบในแชต", "The agent is waiting for an answer in the chat") : t("agent กำลังทำ", "The agent is working")}</p>
          </Loop>
          <Way text={t("อนุมัติ", "Approve")} /><Side top={t("ขั้นถัดไป", "Next stage")} name={next ? stageName(next.slug, next.name) : t("จบงาน", "End")} />
        </div>
        {rounds.length > 0 && <ol className="mt-6 max-w-3xl divide-y border-y">{rounds.map((r, i) => (
          <li key={r.id} className="py-2.5"><p><span className="font-medium">{t("รอบ", "Round")}{" "}{i + 1}{" "}{t("ถูกขอแก้ไข", "had changes requested")}</span> <span className="text-muted-foreground">{fmtAt(r.at)}</span></p>{r.text && <p className="line-clamp-4 wrap-anywhere">{reason(r.text)}</p>}</li>
        ))}</ol>}
      </Panel>}
      {units.size > 0 && <Panel>
        <h2 className="text-lg font-semibold">{t("งานย่อยใน Construction", "Units in Construction")}</h2>
        <p className="mb-2 text-muted-foreground">{t("วนทำทีละงานย่อยจนครบ แล้วจึงทดสอบรวม", "Builds one Unit at a time, then tests them together")}</p>
        <ul className="max-w-3xl divide-y border-y">{[...units].map(([u, ss]) => <li key={u} className="py-2.5"><Two top={u} sub={t(`มีเอกสาร ${[...ss].map((s) => stageName(s)).join(", ")}`, `Has documents for ${[...ss].map((s) => stageName(s)).join(", ")}`)} /></li>)}</ul>
      </Panel>}
      <Panel>
        <h2 className="text-lg font-semibold">{t("วงของทั้งงาน", "The whole work")}</h2>
        {here >= 0 && <p className="mb-5 text-muted-foreground">{t("แต่ละช่วงมีหลายขั้น และทุกขั้นที่ต้องอนุมัติจะวนแบบวงข้างบน", "Each phase has several stages. Every stage that needs approval repeats as shown above")}</p>}
        <div className="flex justify-center lg:justify-start lg:pl-40">
          <Loop label={t(`ผ่านแล้ว ${w.completed} จาก ${w.planned} ขั้น`, `${w.completed} of ${w.planned} stages done`)} current={phase < 0 ? (w.completed ? phases.length : 0) : phase} back={t("ผลตอบรับ เริ่มงานรอบใหม่", "Feedback starts another round")}
            nodes={phases.map((p) => ({ label: p.name, sub: t(`${p.plan.filter((s) => s.state === "completed").length} จาก ${p.plan.length} ขั้น`, `${p.plan.filter((s) => s.state === "completed").length} of ${p.plan.length} stages`) }))}>
            <p className="text-2xl font-semibold tabular-nums">{w.completed}{" "}{t("จาก", "of")}{" "}{w.planned}</p>
            <p className="text-[15px]">{w.lifecycle === "complete" ? t("งานเสร็จแล้ว", "Work is finished") : t("ขั้นที่ผ่านแล้ว", "stages done")}</p>
          </Loop>
        </div>
      </Panel>
    </div>
  );
}
/** ตัดคำนำหน้าและบรรทัดอ้างอิงที่เว็บใส่ไปกับข้อความ เหลือเฉพาะสิ่งที่คนเขียน */
const reason = (s: string) => s.replace(/^Request Changes:\s*/i, "").replace(/(\\n|\n)+\((บันทึกอ้างอิง|Reference only)[\s\S]*$/, "");
const Side = ({ top, name }: { top: string; name: string }) => <div className="text-center lg:w-28 lg:shrink-0"><p className="text-sm text-muted-foreground">{top}</p><p className="font-medium">{name}</p></div>;
const Way = ({ text }: { text?: string }) => <div className="flex items-center gap-1.5 text-[15px] font-medium text-ok lg:flex-col lg:gap-0">{text}<ArrowDown aria-hidden className="size-5 lg:hidden" /><ArrowRight aria-hidden className="hidden size-5 lg:block" /></div>;
