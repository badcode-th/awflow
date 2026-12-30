"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Head, Line, Load, Panel, TextButton, Two } from "@/components/bits";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Paged } from "@/components/paged";
import { Pick } from "@/components/pick";
import { people } from "@/lib/pick";
import { api, post } from "@/lib/api";
import { bangkokDay, fmtDateYear } from "@/lib/format";
import type { Delegation, MyDelegations } from "@/lib/types";
import { t } from "@/lib/i18n";

const day = (shift: number) => new Date(new Date(bangkokDay(shift)).getTime() + 7 * 36e5).toISOString().slice(0, 10);
const STATE = { upcoming: t("ยังไม่เริ่ม", "Not started"), active: t("กำลังใช้", "Active"), ended: t("จบแล้ว", "Ended") };

export function Delegations() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["delegations"], queryFn: () => api<MyDelegations>("/me/delegations") });
  const [open, setOpen] = useState(false);
  const act = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onError: (e) => { toast.error(e.message); }, onSettled: () => qc.invalidateQueries() });
  const row = (d: Delegation, text: string) => <Line key={d.id} main={<Two top={text} sub={t(`${d.project.name} ${fmtDateYear(d.startsAt)} ถึง ${fmtDateYear(new Date(new Date(d.endsAt).getTime() - 1).toISOString())}`, `${d.project.name} ${fmtDateYear(d.startsAt)} to ${fmtDateYear(new Date(new Date(d.endsAt).getTime() - 1).toISOString())}`)} />}>
    <span className={d.state === "active" ? "text-ok" : "text-muted-foreground"}>{STATE[d.state]}</span>{d.state !== "ended" && <TextButton disabled={act.isPending} onClick={() => act.mutate(() => api(`/me/delegations/${d.id}`, { method: "DELETE" }))}>{t("เลิก", "End")}</TextButton>}</Line>;
  return (
    <Load q={q}>{(d) => <Panel><Head title={t("ให้คนอื่นอนุมัติแทน", "Let someone approve for you")} sub={t("ใช้ตอนลา คนรับจะกดในชื่อตัวเอง และบันทึกว่าแทนคุณ", "For when you are away. They act under their own name, and the record says it was for you")} action={d.projects.length > 0 && <BigButton variant="outline" onClick={() => setOpen(true)}>{t("มอบให้คนอื่น", "Delegate")}</BigButton>} />
      {!d.given.length && !d.received.length && <p className="py-2 text-muted-foreground">{d.projects.length ? t("ยังไม่มี", "None") : t("คุณยังไม่มีบทบาทที่มอบต่อได้", "You have no role to delegate")}</p>}
      <Paged items={[...d.given.map((x) => row(x, t(`${x.to.name} อนุมัติแทนคุณ`, `${x.to.name} approves for you`))), ...d.received.map((x) => row(x, t(`คุณอนุมัติแทน ${x.from.name}`, `You approve for ${x.from.name}`)))]} size={10}>{(rows) => rows}</Paged>
      <Dialog open={open} onOpenChange={setOpen}><DialogContent className="sm:max-w-lg">{open && <Form projects={d.projects} busy={act.isPending} onSave={(b) => act.mutate(() => post("/me/delegations", b), { onSuccess: () => { setOpen(false); toast.success(t("มอบแล้ว", "Delegated")); } })} />}</DialogContent></Dialog>
    </Panel>}</Load>
  );
}

function Form({ projects, busy, onSave }: { projects: MyDelegations["projects"]; busy: boolean; onSave: (b: { projectId: string; toId: string; startsAt: string; endsAt: string }) => void }) {
  const [projectId, setProject] = useState(projects[0].id), [to, setTo] = useState(""), [from, setFrom] = useState(day(0)), [until, setUntil] = useState(day(6));
  const p = projects.find((x) => x.id === projectId)!, toId = p.people.some((x) => x.id === to) ? to : "";
  // วันสุดท้ายนับเต็มวัน จึงจบตอนเริ่มวันถัดไป
  const save = () => onSave({ projectId, toId, startsAt: new Date(`${from}T00:00:00+07:00`).toISOString(), endsAt: new Date(new Date(`${until}T00:00:00+07:00`).getTime() + 864e5).toISOString() });
  return <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
    <DialogHeader><DialogTitle>{t("ให้คนอื่นอนุมัติแทน", "Let someone approve for you")}</DialogTitle><DialogDescription className="text-base">{t("มอบบทบาท", "Delegate roles")}{" "}{p.roles.join(", ")}{" "}{t("ของคุณในโปรเจกต์นี้ งานที่คุณเป็นเจ้าของเขาอนุมัติแทนไม่ได้", "your roles in this project. They cannot approve work you own")}</DialogDescription></DialogHeader>
    {projects.length > 1 && <Pick label={t("โปรเจกต์", "Project")} value={projectId} options={projects.map((x) => ({ id: x.id, name: x.name, sub: x.roles.join(", ") }))} onChange={setProject} />}
    {p.people.length ? <Pick label={t("ให้ใครแทน", "Who acts for you")} placeholder={t("เลือกคน", "Choose a person")} value={toId} options={people(p.people)} onChange={setTo} /> : <p>{t("โปรเจกต์นี้ยังไม่มีคนอื่น", "Nobody else is in this project yet")}</p>}
    <div className="grid grid-cols-2 gap-3">{([[t("ตั้งแต่", "From"), from, setFrom, day(0)], [t("ถึงวันที่", "Until"), until, setUntil, from]] as const).map(([t, v, set, min]) => <label key={t} className="grid gap-1 text-[15px] text-muted-foreground">{t}<Input type="date" required min={min} value={v} onChange={(e) => set(e.target.value)} className="h-11 text-base text-foreground md:h-10" /></label>)}</div>
    <BigButton type="submit" disabled={busy || !toId || until < from}>{t("มอบให้", "Delegate")}</BigButton></form>;
}
