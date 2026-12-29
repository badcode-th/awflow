"use client";
import { use, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, DemoTag, Load, Meta, PageHead, Panel, Pill, Two } from "@/components/bits";
import { useMe } from "@/components/first-run";
import { Field } from "@/components/login-form";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, post } from "@/lib/api";
import { fmtAt } from "@/lib/format";
import { requirementsFor, ROLES, STAGE_SLUGS, stageName, type Requirement } from "@/lib/stages";
import type { ProjectAdmin } from "@/lib/types";

type Member = ProjectAdmin["members"][number];
type Open = { kind: "rule"; stage: string; groups: Requirement[] } | { kind: "member"; m: Member; isNew?: boolean } | { kind: "pair"; code: string } | { kind: "user" } | { kind: "revoke"; id: string; name: string };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useQuery({ queryKey: ["admin", id], queryFn: () => api<ProjectAdmin>(`/projects/${id}`) });
  const me = useMe(), qc = useQueryClient();
  const [open, setOpen] = useState<Open | null>(null);
  const act = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onError: (e) => { toast.error(e.message); }, onSettled: () => qc.invalidateQueries() });
  const save = (fn: () => Promise<unknown>) => act.mutate(fn, { onSuccess: () => { setOpen(null); toast.success("บันทึกแล้ว"); } });
  const patch = (body: unknown) => api(`/projects/${id}`, { method: "PATCH", body });
  const pair = () => act.mutate(async () => setOpen({ kind: "pair", code: (await post<{ code: string }>(`/projects/${id}/pair`)).code }));
  return (
    <Load q={q}>{(p) => <>
      <PageHead title="สิทธิ์และเครื่อง" sub={<Meta><span>{p.name}</span>{p.demo && <DemoTag />}</Meta>} />
      <Panel><Head title="เครื่อง" action={!p.demo && <BigButton onClick={pair} disabled={act.isPending}>เพิ่มเครื่อง</BigButton>} />
        {!p.machines.length && <p className="py-2 text-muted-foreground">{p.demo ? "โปรเจกต์ตัวอย่างไม่ใช้เครื่องจริง" : "ยังไม่มีเครื่อง"}</p>}
        {p.machines.map((m) => <Line key={m.id} main={<Two top={m.name} sub={`AI-DLC ${m.aidlcVersion ?? "ไม่ทราบรุ่น"}, ติดต่อล่าสุด ${fmtAt(m.lastSeenAt)}`} />}><Pill text={m.online ? "ออนไลน์" : "ออฟไลน์"} tone={m.online ? "ok" : "plain"} /><BigButton variant="ghost" className="px-3 underline underline-offset-3" onClick={() => setOpen({ kind: "revoke", id: m.id, name: m.name })}>ยกเลิก</BigButton></Line>)}
      </Panel>
      <Panel><Head title="คนในโปรเจกต์" action={me.data?.isAdmin && <BigButton variant="outline" onClick={() => setOpen({ kind: "user" })}>สร้างบัญชีใหม่</BigButton>} />
        {p.members.map((m) => <Line key={m.id} main={<Two top={m.name} sub={`${m.username}${m.isAdmin ? " (ผู้ดูแล)" : ""}`} />}><span>{m.roles.join(", ") || "ดูได้อย่างเดียว"}</span><BigButton variant="ghost" className="px-3 underline underline-offset-3" onClick={() => setOpen({ kind: "member", m })}>แก้</BigButton></Line>)}
        {p.others.map((u) => <Line key={u.id} main={<Two top={u.name} sub={`${u.username} ยังไม่อยู่ในโปรเจกต์นี้`} />}><BigButton variant="ghost" className="px-3 underline underline-offset-3" onClick={() => setOpen({ kind: "member", isNew: true, m: { ...u, isAdmin: false, roles: [] } })}>เพิ่มเข้าโปรเจกต์</BigButton></Line>)}
      </Panel>
      <Panel><Head title="ใครอนุมัติขั้นไหน" sub="“หรือ” คือใครคนหนึ่งก็พอ “และ” คือต้องครบทุกฝ่าย" />
        {STAGE_SLUGS.map((s) => { const groups = requirementsFor(s, p.rules); return <Line key={s} main={<Two top={stageName(s)} sub={groups.map((g) => g.join(" หรือ ")).join(" และ ")} />}><BigButton variant="ghost" className="px-3 underline underline-offset-3" aria-label={`แก้ผู้อนุมัติขั้น ${stageName(s)}`} onClick={() => setOpen({ kind: "rule", stage: s, groups })}>แก้</BigButton></Line>; })}
      </Panel>
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          {open?.kind === "rule" && <RuleForm key={open.stage} {...open} busy={act.isPending} onSave={(requirements) => save(() => patch({ rule: { stage: open.stage, requirements } }))} />}
          {open?.kind === "member" && <MemberForm key={open.m.id} m={open.m} isNew={open.isNew} busy={act.isPending} onSave={(x) => save(() => patch({ member: { userId: open.m.id, ...x } }))} />}
          {open?.kind === "user" && <><DialogHeader><DialogTitle>สร้างบัญชีใหม่</DialogTitle><DialogDescription className="text-base">ส่งชื่อผู้ใช้และรหัสผ่านให้เจ้าตัวเอง แล้วเพิ่มเข้าโปรเจกต์</DialogDescription></DialogHeader>
            <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); const b = Object.fromEntries(new FormData(e.currentTarget)); save(() => post("/users", b)); }}><Field name="name" label="ชื่อที่แสดง" /><Field name="username" label="ชื่อผู้ใช้" autoComplete="off" /><Field name="password" label="รหัสผ่าน อย่างน้อย 10 ตัว" type="password" minLength={10} autoComplete="new-password" /><BigButton type="submit" disabled={act.isPending}>สร้างบัญชี</BigButton></form></>}
          {open?.kind === "revoke" && <><DialogHeader><DialogTitle>ยกเลิกเครื่อง {open.name}?</DialogTitle><DialogDescription className="text-base">เครื่องนี้จะส่งข้อมูลและรับผลอนุมัติไม่ได้อีก ถ้าจะใช้ใหม่ต้องจับคู่อีกครั้ง</DialogDescription></DialogHeader><BigButton disabled={act.isPending} onClick={() => save(() => api(`/machines/${open.id}`, { method: "DELETE" }))}>ยกเลิกเครื่องนี้</BigButton></>}
          {open?.kind === "pair" && <Pairing code={open.code} />}
        </DialogContent>
      </Dialog>
    </>}</Load>
  );
}
function Head({ title, sub, action }: { title: string; sub?: string; action?: React.ReactNode }) {
  return <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-2"><div><h2 className="text-lg font-semibold">{title}</h2>{sub && <p className="text-muted-foreground">{sub}</p>}</div>{action}</div>;
}
function Line({ main, children }: { main: React.ReactNode; children: React.ReactNode }) {
  return <div className="flex flex-wrap items-center gap-4 border-b py-2"><div className="min-w-52 flex-1">{main}</div>{children}</div>;
}
function Checks({ value, onChange, legend }: { value: string[]; onChange: (v: string[]) => void; legend: string }) {
  return <fieldset><legend className="mb-1 font-medium">{legend}</legend><div className="flex flex-wrap gap-x-5">{ROLES.map((r) => <Check key={r} label={r} checked={value.includes(r)} onChange={(on) => onChange(on ? [...value, r] : value.filter((x) => x !== r))} />)}</div></fieldset>;
}
function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="size-5 accent-foreground" checked={checked} onChange={(e) => onChange(e.target.checked)} />{label}</label>;
}
function RuleForm({ stage, groups, busy, onSave }: { stage: string; groups: Requirement[]; busy: boolean; onSave: (g: Requirement[]) => void }) {
  const [gs, setGs] = useState(groups);
  return <><DialogHeader><DialogTitle>ผู้อนุมัติขั้น {stageName(stage)}</DialogTitle><DialogDescription className="text-base">เรื่องที่รออยู่และยังไม่มีใครกดจะใช้กฎใหม่ทันที</DialogDescription></DialogHeader>
    {gs.map((g, i) => <Checks key={i} legend={gs.length > 1 ? `กลุ่มที่ ${i + 1}` : "ใครอนุมัติได้"} value={g} onChange={(v) => setGs(gs.map((x, j) => (j === i ? v : x)))} />)}
    {gs.length < 3 && <BigButton variant="outline" onClick={() => setGs([...gs, []])}>เพิ่มกลุ่มที่ต้องผ่านด้วย</BigButton>}
    <BigButton disabled={busy || !gs.some((g) => g.length)} onClick={() => onSave(gs.filter((g) => g.length))}>บันทึก</BigButton></>;
}
function MemberForm({ m, isNew, busy, onSave }: { m: Member; isNew?: boolean; busy: boolean; onSave: (x: { roles: string[]; isAdmin: boolean; remove?: boolean }) => void }) {
  const [roles, setRoles] = useState(m.roles), [isAdmin, setAdmin] = useState(m.isAdmin);
  return <><DialogHeader><DialogTitle>{m.name}</DialogTitle><DialogDescription className="text-base">ผู้ดูแลที่ไม่มีบทบาทจะแก้สิทธิ์ได้ แต่อนุมัติแทนไม่ได้</DialogDescription></DialogHeader>
    <Checks legend="บทบาท" value={roles} onChange={setRoles} /><Check label="เป็นผู้ดูแลโปรเจกต์" checked={isAdmin} onChange={setAdmin} />
    <BigButton disabled={busy} onClick={() => onSave({ roles, isAdmin })}>บันทึก</BigButton>{!isNew && <BigButton variant="outline" disabled={busy} onClick={() => onSave({ roles: [], isAdmin: false, remove: true })}>นำออกจากโปรเจกต์</BigButton>}</>;
}
function Pairing({ code }: { code: string }) {
  const url = window.location.origin;
  const cmds = [`npm run connector -- pair --url ${url} --code ${code} --dir /ที่อยู่/โปรเจกต์ที่มี-aidlc`, "npm run connector -- run --dir /ที่อยู่/โปรเจกต์ที่มี-aidlc"];
  return <><DialogHeader><DialogTitle>เพิ่มเครื่อง</DialogTitle><DialogDescription className="text-base">รหัสใช้ได้ครั้งเดียว ภายใน 10 นาที</DialogDescription></DialogHeader>
    <p className="bg-muted py-4 text-center font-mono text-2xl font-semibold tracking-wide">{code}</p>
    <ol className="grid min-w-0 list-decimal gap-3 pl-5"><li>เปิดเทอร์มินัลในโฟลเดอร์ awflow บนเครื่องของ dev แล้วจับคู่<Cmd text={cmds[0]} /></li><li>เปิดตัวเชื่อมทิ้งไว้ระหว่างทำงาน<Cmd text={cmds[1]} /></li></ol></>;
}
const Cmd = ({ text }: { text: string }) => <code className="mt-1 block rounded-sm bg-muted p-3 font-mono text-sm wrap-anywhere select-all">{text}</code>;
