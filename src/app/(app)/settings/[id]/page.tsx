"use client";
import { use, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Check, Choose, DemoTag, Head, Line, LinkButton, Load, Meta, PageHead, Panel, Pill, TextButton, Two } from "@/components/bits";
import { useMe } from "@/components/first-run";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, post } from "@/lib/api";
import { fmtAt } from "@/lib/format";
import { requirementsFor, ROLES, STAGE_SLUGS, stageName, type Requirement } from "@/lib/stages";
import type { ApprovalPolicy, ProjectAdmin } from "@/lib/types";

type Member = ProjectAdmin["members"][number];
type Open = { kind: "rule"; stage: string; groups: Requirement[] } | { kind: "member"; m: Member; isNew?: boolean } | { kind: "pair"; code: string } | { kind: "whose" } | { kind: "remove"; m: Member } | { kind: "revoke"; id: string; name: string };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useQuery({ queryKey: ["admin", id], queryFn: () => api<ProjectAdmin>(`/projects/${id}`) });
  const me = useMe(), qc = useQueryClient();
  const [open, setOpen] = useState<Open | null>(null);
  const act = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onError: (e) => { toast.error(e.message); }, onSettled: () => qc.invalidateQueries() });
  const save = (fn: () => Promise<unknown>) => act.mutate(fn, { onSuccess: () => { setOpen(null); toast.success("บันทึกแล้ว"); } });
  const setPolicy = (policy: ApprovalPolicy) => save(() => patch({ policy }));
  const patch = (body: unknown) => api(`/projects/${id}`, { method: "PATCH", body });
  const pair = (userId: string) => act.mutate(async () => setOpen({ kind: "pair", code: (await post<{ code: string }>(`/projects/${id}/pair`, { userId })).code }));
  return (
    <Load q={q}>{(p) => <>
      <PageHead title="สิทธิ์และเครื่อง" sub={<Meta><span>{p.name}</span>{p.demo && <DemoTag />}</Meta>} />
      <Panel><Head title="เครื่อง" action={!p.demo && <BigButton onClick={() => setOpen({ kind: "whose" })}>เพิ่มเครื่อง</BigButton>} />
        {!p.machines.length && <p className="py-2 text-muted-foreground">{p.demo ? "โปรเจกต์ตัวอย่างไม่ใช้เครื่องจริง" : "ยังไม่มีเครื่อง"}</p>}
        {p.machines.map((m) => <Line key={m.id} main={<Two top={m.name} sub={`${m.owner ? `ของ ${m.owner}, ` : ""}AI-DLC ${m.aidlcVersion ?? "ไม่ทราบรุ่น"}, ติดต่อล่าสุด ${fmtAt(m.lastSeenAt)}`} />}><Pill text={m.online ? "ออนไลน์" : "ออฟไลน์"} tone={m.online ? "ok" : "plain"} /><TextButton onClick={() => setOpen({ kind: "revoke", id: m.id, name: m.name })}>ยกเลิก</TextButton></Line>)}
      </Panel>
      <Panel><Head title="คนในโปรเจกต์" action={me.data?.isAdmin && <LinkButton variant="outline" href="/people">จัดการบัญชี</LinkButton>} />
        {p.members.map((m) => <Line key={m.id} main={<Two top={m.name} sub={`${m.username}${m.isAdmin ? " (ผู้ดูแล)" : ""}${m.disabled ? " ปิดบัญชีแล้ว" : ""}`} />}><span>{m.roles.join(", ") || "ดูได้อย่างเดียว"}</span><TextButton onClick={() => setOpen({ kind: "member", m })}>แก้</TextButton></Line>)}
        {p.others.map((u) => <Line key={u.id} main={<Two top={u.name} sub={`${u.username} ยังไม่อยู่ในโปรเจกต์นี้`} />}><TextButton onClick={() => setOpen({ kind: "member", isNew: true, m: { ...u, isAdmin: false, roles: [], disabled: false, machines: 0 } })}>เพิ่มเข้าโปรเจกต์</TextButton></Line>)}
      </Panel>
      <Panel><Head title="กันอนุมัติกันเอง" />
        <Check label="เจ้าของงานอนุมัติงานตัวเองไม่ได้" sub="เจ้าของงานคือคนที่ agent ทำงานอยู่บนเครื่องของเขา ยังขอแก้ไขได้" checked={!p.policy.ownerCanApprove} disabled={act.isPending} onChange={(on) => setPolicy({ ...p.policy, ownerCanApprove: !on })} />
        <Check label="หนึ่งคนนับได้บทบาทเดียวต่อเรื่อง" sub="ถ้าต้องผ่านสองฝ่าย ต้องเป็นคนละคน" checked={!p.policy.oneManyRoles} disabled={act.isPending} onChange={(on) => setPolicy({ ...p.policy, oneManyRoles: !on })} />
        {p.members.filter((m) => !m.disabled && m.roles.length).length < 2 && !(p.policy.ownerCanApprove && p.policy.oneManyRoles) && <p className="mt-1 text-wait">มีคนที่อนุมัติได้ไม่ถึงสองคน บางเรื่องจะผ่านไม่ได้ เพิ่มคน หรือปิดสองข้อนี้ถ้าทำงานคนเดียว</p>}
      </Panel>
      <Panel><Head title="ใครอนุมัติขั้นไหน" sub="“หรือ” คือใครคนหนึ่งก็พอ “และ” คือต้องครบทุกฝ่าย" />
        {STAGE_SLUGS.map((s) => { const groups = requirementsFor(s, p.rules); return <Line key={s} main={<Two top={stageName(s)} sub={groups.map((g) => g.join(" หรือ ")).join(" และ ")} />}><TextButton aria-label={`แก้ผู้อนุมัติขั้น ${stageName(s)}`} onClick={() => setOpen({ kind: "rule", stage: s, groups })}>แก้</TextButton></Line>; })}
      </Panel>
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          {open?.kind === "rule" && <RuleForm key={open.stage} {...open} busy={act.isPending} onSave={(requirements) => save(() => patch({ rule: { stage: open.stage, requirements } }))} />}
          {open?.kind === "member" && <MemberForm key={open.m.id} m={open.m} isNew={open.isNew} busy={act.isPending} onRemove={() => setOpen({ kind: "remove", m: open.m })} onSave={(x) => save(() => patch({ member: { userId: open.m.id, ...x } }))} />}
          {open?.kind === "whose" && <Whose members={p.members.filter((m) => !m.disabled)} me={me.data?.id} busy={act.isPending} onNext={pair} />}
          {open?.kind === "remove" && <><DialogHeader><DialogTitle>นำ {open.m.name} ออกจากโปรเจกต์?</DialogTitle><DialogDescription className="text-base">จะมีผลทันที เพิ่มกลับได้ แต่เครื่องต้องจับคู่ใหม่</DialogDescription></DialogHeader>
            <ul className="list-disc pl-5"><li>ดูโปรเจกต์นี้ไม่ได้อีก</li><li>{open.m.machines ? `ตัดเครื่องของเขา ${open.m.machines} เครื่อง` : "ไม่มีเครื่องที่ต้องตัด"}</li><li>ผลที่เขากดแต่ agent ยังไม่ได้รับ จะไม่ถูกส่ง</li></ul>
            <BigButton disabled={act.isPending} onClick={() => save(() => patch({ member: { userId: open.m.id, roles: [], isAdmin: false, remove: true } }))}>นำออก</BigButton></>}
          {open?.kind === "revoke" && <><DialogHeader><DialogTitle>ยกเลิกเครื่อง {open.name}?</DialogTitle><DialogDescription className="text-base">เครื่องนี้จะส่งข้อมูลและรับผลอนุมัติไม่ได้อีก ถ้าจะใช้ใหม่ต้องจับคู่อีกครั้ง</DialogDescription></DialogHeader><BigButton disabled={act.isPending} onClick={() => save(() => api(`/machines/${open.id}`, { method: "DELETE" }))}>ยกเลิกเครื่องนี้</BigButton></>}
          {open?.kind === "pair" && <Pairing code={open.code} />}
        </DialogContent>
      </Dialog>
    </>}</Load>
  );
}
function Checks({ value, onChange, legend }: { value: string[]; onChange: (v: string[]) => void; legend: string }) {
  return <fieldset><legend className="mb-1 font-medium">{legend}</legend><div className="flex flex-wrap gap-x-5">{ROLES.map((r) => <Check key={r} label={r} checked={value.includes(r)} onChange={(on) => onChange(on ? [...value, r] : value.filter((x) => x !== r))} />)}</div></fieldset>;
}
function RuleForm({ stage, groups, busy, onSave }: { stage: string; groups: Requirement[]; busy: boolean; onSave: (g: Requirement[]) => void }) {
  const [gs, setGs] = useState(groups);
  return <><DialogHeader><DialogTitle>ผู้อนุมัติขั้น {stageName(stage)}</DialogTitle><DialogDescription className="text-base">เรื่องที่รออยู่และยังไม่มีใครกดจะใช้กฎใหม่ทันที</DialogDescription></DialogHeader>
    {gs.map((g, i) => <Checks key={i} legend={gs.length > 1 ? `กลุ่มที่ ${i + 1}` : "ใครอนุมัติได้"} value={g} onChange={(v) => setGs(gs.map((x, j) => (j === i ? v : x)))} />)}
    {gs.length < 3 && <BigButton variant="outline" onClick={() => setGs([...gs, []])}>เพิ่มกลุ่มที่ต้องผ่านด้วย</BigButton>}
    <BigButton disabled={busy || !gs.some((g) => g.length)} onClick={() => onSave(gs.filter((g) => g.length))}>บันทึก</BigButton></>;
}
function MemberForm({ m, isNew, busy, onSave, onRemove }: { m: Member; isNew?: boolean; busy: boolean; onSave: (x: { roles: string[]; isAdmin: boolean }) => void; onRemove: () => void }) {
  const [roles, setRoles] = useState(m.roles), [isAdmin, setAdmin] = useState(m.isAdmin);
  return <><DialogHeader><DialogTitle>{m.name}</DialogTitle><DialogDescription className="text-base">ผู้ดูแลที่ไม่มีบทบาทจะแก้สิทธิ์ได้ แต่อนุมัติแทนไม่ได้</DialogDescription></DialogHeader>
    <Checks legend="บทบาท" value={roles} onChange={setRoles} /><Check label="เป็นผู้ดูแลโปรเจกต์" checked={isAdmin} onChange={setAdmin} />
    <BigButton disabled={busy} onClick={() => onSave({ roles, isAdmin })}>บันทึก</BigButton>{!isNew && <BigButton variant="outline" disabled={busy} onClick={onRemove}>นำออกจากโปรเจกต์</BigButton>}</>;
}
function Whose({ members, me, busy, onNext }: { members: Member[]; me?: string; busy: boolean; onNext: (id: string) => void }) {
  const [id, setId] = useState(members.find((m) => m.id === me)?.id ?? members[0]?.id ?? "");
  return <><DialogHeader><DialogTitle>เครื่องนี้ของใคร</DialogTitle><DialogDescription className="text-base">ใช้บอกว่าใครเป็นเจ้าของงาน และตัดเครื่องให้เองเมื่อเขาออกจากทีม</DialogDescription></DialogHeader>
    <Choose label="เจ้าของเครื่อง" value={id} options={members.map((m) => [m.id, m.name] as const)} onChange={setId} /><BigButton disabled={busy || !id} onClick={() => onNext(id)}>ขอรหัสจับคู่</BigButton></>;
}
function Pairing({ code }: { code: string }) {
  const url = window.location.origin;
  const cmds = [`npm run connector -- pair --url ${url} --code ${code} --dir /ที่อยู่/โปรเจกต์ที่มี-aidlc`, "npm run connector -- run --dir /ที่อยู่/โปรเจกต์ที่มี-aidlc"];
  return <><DialogHeader><DialogTitle>เพิ่มเครื่อง</DialogTitle><DialogDescription className="text-base">รหัสใช้ได้ครั้งเดียว ภายใน 10 นาที</DialogDescription></DialogHeader>
    <p className="bg-muted py-4 text-center font-mono text-2xl font-semibold tracking-wide">{code}</p>
    <ol className="grid min-w-0 list-decimal gap-3 pl-5"><li>เปิดเทอร์มินัลในโฟลเดอร์ awflow บนเครื่องของ dev แล้วจับคู่<Cmd text={cmds[0]} /></li><li>เปิดตัวเชื่อมทิ้งไว้ระหว่างทำงาน<Cmd text={cmds[1]} /></li></ol></>;
}
const Cmd = ({ text }: { text: string }) => <code className="mt-1 block rounded-sm bg-muted p-3 font-mono text-sm wrap-anywhere select-all">{text}</code>;
