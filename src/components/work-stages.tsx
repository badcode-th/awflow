"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Circle, CircleCheck, CircleDot, CircleSlash } from "lucide-react";
import { Panel } from "@/components/bits";
import { Doc } from "@/components/markdown";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { api } from "@/lib/api";
import { fmtAt, fmtDay } from "@/lib/format";
import { stageName } from "@/lib/stages";
import { gateLabel } from "@/lib/status";
import type { DocRef, WorkDetail } from "@/lib/types";

export function WorkStages({ w }: { w: WorkDetail }) {
  const [open, setOpen] = useState<DocRef | null>(null);
  const stages = w.phases.filter((p) => p.id !== "initialization").flatMap((p) => p.stages).filter((s) => s.inPlan);
  const groups = [...new Set(w.docs.map((d) => d.stage))];
  return (
    <div className="grid items-start gap-10 lg:grid-cols-[260px_minmax(0,1fr)]">
      <Panel><h2 className="mb-3 text-lg font-semibold">ขั้นตอน</h2>
        <ol className="grid gap-3">{stages.map((s) => {
          const gate = w.gate?.stage === s.slug ? w.gate : null;
          const [Icon, color, text] = gate ? [CircleDot, "text-wait", gateLabel(gate).text] as const
            : s.state === "completed" ? [CircleCheck, "text-ok", `ผ่าน${s.completedAt ? ` ${fmtDay(s.completedAt)}` : "แล้ว"}`] as const
            : s.state === "skipped" ? [CircleSlash, "text-muted-foreground", "ข้าม"] as const
            : s.slug === w.stage ? [CircleDot, "text-info", w.questions ? "agent รอคำตอบในแชต" : "กำลังทำ"] as const : [Circle, "text-zinc-300", ""] as const;
          return <li key={s.slug} className="flex gap-3"><Icon aria-hidden className={`mt-0.5 size-5 shrink-0 ${color}`} /><div><p className={text ? "font-medium" : "text-muted-foreground"}>{stageName(s.slug, s.name)}{!text && <span className="sr-only"> ยังไม่ถึง</span>}</p><p className="text-[15px] text-muted-foreground">{text}{s.revisions ? ` แก้ ${s.revisions} รอบ` : ""}</p></div></li>;
        })}</ol>
      </Panel>
      <div className="grid gap-10">
        <Panel><h2 className="mb-1 text-lg font-semibold">เอกสาร</h2>
          {!groups.length && <p className="text-muted-foreground">ยังไม่มีเอกสาร</p>}
          {groups.map((g) => <div key={g} className="py-2"><h3 className="text-[15px] text-muted-foreground">{g ? stageName(g) : "เอกสารอื่น"}</h3>
            <ul>{w.docs.filter((d) => d.stage === g).map((d) => <li key={d.path}><button type="button" onClick={() => setOpen(d)} className="-mx-2 min-h-11 rounded-lg px-2 text-left wrap-anywhere underline decoration-zinc-300 underline-offset-4 hover:bg-muted">{d.name}</button></li>)}</ul></div>)}
        </Panel>
        <Panel><h2 className="mb-1 text-lg font-semibold">ใครตัดสินใจอะไร</h2>
          {!w.decisions.length && <p className="text-muted-foreground">ยังไม่มี</p>}
          <ul>{w.decisions.map((d) => <li key={d.serial} className="py-2"><p className="font-medium">{d.name}{d.behalf && ` แทน ${d.behalf}`} ({d.roles.join(", ")}) {d.kind === "approve" ? "อนุมัติ" : "ขอแก้ไข"}</p><p className="text-[15px] text-muted-foreground">{stageName(d.stage)} ฉบับ {d.version} เมื่อ {fmtAt(d.at)}{d.note && <span className="block text-foreground">{d.note}</span>}</p></li>)}</ul>
        </Panel>
      </div>
      <Sheet open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <SheetContent className="w-full! max-w-3xl! overflow-y-auto"><SheetHeader><SheetTitle className="text-xl">{open?.name}</SheetTitle></SheetHeader><div className="px-6 pb-8">{open && <Body work={w.id} doc={open} />}</div></SheetContent>
      </Sheet>
    </div>
  );
}
function Body({ work, doc }: { work: string; doc: DocRef }) {
  const q = useQuery({ queryKey: ["doc", work, doc.path, doc.sha], queryFn: () => api<{ text: string }>(`/works/${work}/doc?path=${encodeURIComponent(doc.path)}`), refetchInterval: false });
  return q.data ? <Doc text={q.data.text} /> : <p className="text-muted-foreground">{q.error?.message ?? "กำลังโหลด"}</p>;
}
