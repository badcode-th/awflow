import { ArrowDown, ArrowRight } from "lucide-react";
import { Panel, Two } from "@/components/bits";
import { Loop } from "@/components/loop";
import { fmtAt } from "@/lib/format";
import { stageName } from "@/lib/stages";
import { gateLabel } from "@/lib/status";
import type { WorkDetail } from "@/lib/types";

const STEPS = [{ label: "agent ทำงาน" }, { label: "ตรวจอัตโนมัติ" }, { label: "AI อีกตัวตรวจ" }, { label: "คนอนุมัติ" }];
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
        <h2 className="text-lg font-semibold">วงของขั้นนี้: {stageName(plan[here].slug, plan[here].name)}</h2>
        <p className="mb-5 text-muted-foreground">วนจนกว่าคนจะกด Approve แล้วจึงไปขั้นถัดไป</p>
        <div className="flex flex-col items-center gap-3 lg:flex-row lg:gap-5">
          {prev && <><Side top="ผ่านมาแล้ว" name={stageName(prev.slug, prev.name)} /><Way /></>}
          <Loop label={`รอบ ${rounds.length + 1} ตอนนี้อยู่ที่${STEPS[step].label}`} nodes={STEPS} current={step} urgent={!!w.gate?.mine || (!w.gate && w.questions > 0)}
            back={rounds.length ? `ขอแก้ไขมาแล้ว ${rounds.length} ครั้ง` : "ขอแก้ไข กลับไปทำใหม่"} backUsed={rounds.length > 0}>
            <p className="text-2xl font-semibold">รอบ {rounds.length + 1}</p>
            <p className="text-[15px] leading-snug">{w.gate ? gateLabel(w.gate).text : w.questions ? "agent รอคำตอบในแชต" : "agent กำลังทำ"}</p>
          </Loop>
          <Way text="Approve" /><Side top="ขั้นถัดไป" name={next ? stageName(next.slug, next.name) : "จบงาน"} />
        </div>
        {rounds.length > 0 && <ol className="mt-6 max-w-3xl divide-y border-y">{rounds.map((r, i) => (
          <li key={r.id} className="py-2.5"><p><span className="font-medium">รอบ {i + 1} ถูกขอแก้ไข</span> <span className="text-muted-foreground">{fmtAt(r.at)}</span></p>{r.text && <p className="line-clamp-4 wrap-anywhere">{reason(r.text)}</p>}</li>
        ))}</ol>}
      </Panel>}
      {units.size > 0 && <Panel>
        <h2 className="text-lg font-semibold">งานย่อยใน Construction</h2>
        <p className="mb-2 text-muted-foreground">วนทำทีละงานย่อยจนครบ แล้วจึงทดสอบรวม</p>
        <ul className="max-w-3xl divide-y border-y">{[...units].map(([u, ss]) => <li key={u} className="py-2.5"><Two top={u} sub={`มีเอกสาร ${[...ss].map((s) => stageName(s)).join(", ")}`} /></li>)}</ul>
      </Panel>}
      <Panel>
        <h2 className="text-lg font-semibold">วงของทั้งงาน</h2>
        {here >= 0 && <p className="mb-5 text-muted-foreground">แต่ละช่วงมีหลายขั้น และทุกขั้นที่ต้องอนุมัติจะวนแบบวงข้างบน</p>}
        <div className="flex justify-center lg:justify-start lg:pl-40">
          <Loop label={`ผ่านแล้ว ${w.completed} จาก ${w.planned} ขั้น`} current={phase < 0 ? (w.completed ? phases.length : 0) : phase} back="ผลตอบรับ เริ่มงานรอบใหม่"
            nodes={phases.map((p) => ({ label: p.name, sub: `${p.plan.filter((s) => s.state === "completed").length} จาก ${p.plan.length} ขั้น` }))}>
            <p className="text-2xl font-semibold tabular-nums">{w.completed} จาก {w.planned}</p>
            <p className="text-[15px]">{w.lifecycle === "complete" ? "งานเสร็จแล้ว" : "ขั้นที่ผ่านแล้ว"}</p>
          </Loop>
        </div>
      </Panel>
    </div>
  );
}
/** ตัดคำนำหน้าและบรรทัดอ้างอิงที่เว็บใส่ไปกับข้อความ เหลือเฉพาะสิ่งที่คนเขียน */
const reason = (s: string) => s.replace(/^Request Changes:\s*/i, "").replace(/(\\n|\n)+\((บันทึกอ้างอิง)[\s\S]*$/, "");
const Side = ({ top, name }: { top: string; name: string }) => <div className="text-center lg:w-28 lg:shrink-0"><p className="text-sm text-muted-foreground">{top}</p><p className="font-medium">{name}</p></div>;
const Way = ({ text }: { text?: string }) => <div className="flex items-center gap-1.5 text-[15px] font-medium text-ok lg:flex-col lg:gap-0">{text}<ArrowDown aria-hidden className="size-5 lg:hidden" /><ArrowRight aria-hidden className="hidden size-5 lg:block" /></div>;
