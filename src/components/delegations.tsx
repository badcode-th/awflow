"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Choose, Head, Line, Load, Panel, TextButton, Two } from "@/components/bits";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, post } from "@/lib/api";
import { bangkokDay, fmtDateYear } from "@/lib/format";
import type { Delegation, MyDelegations } from "@/lib/types";

const day = (shift: number) => new Date(new Date(bangkokDay(shift)).getTime() + 7 * 36e5).toISOString().slice(0, 10);
const STATE = { upcoming: "ยังไม่เริ่ม", active: "กำลังใช้", ended: "จบแล้ว" };

export function Delegations() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["delegations"], queryFn: () => api<MyDelegations>("/me/delegations") });
  const [open, setOpen] = useState(false);
  const act = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onError: (e) => { toast.error(e.message); }, onSettled: () => qc.invalidateQueries() });
  const row = (d: Delegation, text: string) => <Line key={d.id} main={<Two top={text} sub={`${d.project.name} ${fmtDateYear(d.startsAt)} ถึง ${fmtDateYear(new Date(new Date(d.endsAt).getTime() - 1).toISOString())}`} />}>
    <span className={d.state === "active" ? "text-ok" : "text-muted-foreground"}>{STATE[d.state]}</span>{d.state !== "ended" && <TextButton disabled={act.isPending} onClick={() => act.mutate(() => api(`/me/delegations/${d.id}`, { method: "DELETE" }))}>เลิก</TextButton>}</Line>;
  return (
    <Load q={q}>{(d) => <Panel><Head title="ให้คนอื่นอนุมัติแทน" sub="ใช้ตอนลา คนรับจะกดในชื่อตัวเอง และบันทึกว่าแทนคุณ" action={d.projects.length > 0 && <BigButton variant="outline" onClick={() => setOpen(true)}>มอบให้คนอื่น</BigButton>} />
      {!d.given.length && !d.received.length && <p className="py-2 text-muted-foreground">{d.projects.length ? "ยังไม่มี" : "คุณยังไม่มีบทบาทที่มอบต่อได้"}</p>}
      {d.given.map((x) => row(x, `${x.to.name} อนุมัติแทนคุณ`))}{d.received.map((x) => row(x, `คุณอนุมัติแทน ${x.from.name}`))}
      <Dialog open={open} onOpenChange={setOpen}><DialogContent className="sm:max-w-lg">{open && <Form projects={d.projects} busy={act.isPending} onSave={(b) => act.mutate(() => post("/me/delegations", b), { onSuccess: () => { setOpen(false); toast.success("มอบแล้ว"); } })} />}</DialogContent></Dialog>
    </Panel>}</Load>
  );
}

function Form({ projects, busy, onSave }: { projects: MyDelegations["projects"]; busy: boolean; onSave: (b: { projectId: string; toId: string; startsAt: string; endsAt: string }) => void }) {
  const [projectId, setProject] = useState(projects[0].id), [to, setTo] = useState(""), [from, setFrom] = useState(day(0)), [until, setUntil] = useState(day(6));
  const p = projects.find((x) => x.id === projectId)!, toId = p.people.some((x) => x.id === to) ? to : p.people[0]?.id ?? "";
  // วันสุดท้ายนับเต็มวัน จึงจบตอนเริ่มวันถัดไป
  const save = () => onSave({ projectId, toId, startsAt: new Date(`${from}T00:00:00+07:00`).toISOString(), endsAt: new Date(new Date(`${until}T00:00:00+07:00`).getTime() + 864e5).toISOString() });
  return <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
    <DialogHeader><DialogTitle>ให้คนอื่นอนุมัติแทน</DialogTitle><DialogDescription className="text-base">มอบบทบาท {p.roles.join(", ")} ของคุณในโปรเจกต์นี้ งานที่คุณเป็นเจ้าของเขาอนุมัติแทนไม่ได้</DialogDescription></DialogHeader>
    {projects.length > 1 && <Choose label="โปรเจกต์" value={projectId} options={projects.map((x) => [x.id, x.name] as const)} onChange={setProject} />}
    {p.people.length ? <Choose label="ให้ใครแทน" value={toId} options={p.people.map((x) => [x.id, x.name] as const)} onChange={setTo} /> : <p>โปรเจกต์นี้ยังไม่มีคนอื่น</p>}
    <div className="grid grid-cols-2 gap-3">{([["ตั้งแต่", from, setFrom, day(0)], ["ถึงวันที่", until, setUntil, from]] as const).map(([t, v, set, min]) => <label key={t} className="grid gap-1 text-[15px] text-muted-foreground">{t}<Input type="date" required min={min} value={v} onChange={(e) => set(e.target.value)} className="h-11 text-base text-foreground md:h-10" /></label>)}</div>
    <BigButton type="submit" disabled={busy || !toId || until < from}>มอบให้</BigButton></form>;
}
