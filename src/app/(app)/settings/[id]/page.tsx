"use client";
import { use, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Check, DemoTag, Empty, Head, Line, LinkButton, Load, Meta, PageHead, Panel, Pill, TextButton, Two } from "@/components/bits";
import { Find, Pick } from "@/components/pick";
import { Paged, Tabs, useTab } from "@/components/paged";
import { StageGroups } from "@/components/stage-groups";
import { StagePlan } from "@/components/stage-plan";
import { Webhooks } from "@/components/webhooks";
import { Checks, RuleForm } from "@/components/rule-form";
import { ApplyRuleSet } from "@/components/rule-sets";
import { Cmd, CONNECTOR, OldConnector, UpdateConnector } from "@/components/connector-help";
import { useMe } from "@/components/first-run";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, post } from "@/lib/api";
import { matches, people } from "@/lib/pick";
import { fmtAt } from "@/lib/format";
import { requirementsFor, type Requirement } from "@/lib/stages";
import type { ApprovalPolicy, ProjectAdmin } from "@/lib/types";
import { t } from "@/lib/i18n";

type Member = ProjectAdmin["members"][number];
type Open = { kind: "rule"; stage: string; groups: Requirement[] } | { kind: "member"; m: Member } | { kind: "add" } | { kind: "pair"; code: string } | { kind: "whose" } | { kind: "remove"; m: Member } | { kind: "revoke"; id: string; name: string };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useQuery({ queryKey: ["admin", id], queryFn: () => api<ProjectAdmin>(`/projects/${id}`) });
  const [chosen, setTab] = useTab(["people", "machines", "stages", "rules", "notify"]);
  const me = useMe(), qc = useQueryClient();
  const [open, setOpen] = useState<Open | null>(null), [find, setFind] = useState("");
  const act = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onError: (e) => { toast.error(e.message); }, onSettled: () => qc.invalidateQueries() });
  const save = (fn: () => Promise<unknown>) => act.mutate(fn, { onSuccess: () => { setOpen(null); toast.success(t("บันทึกแล้ว", "Saved")); } });
  const setPolicy = (policy: ApprovalPolicy) => save(() => patch({ policy }));
  const patch = (body: unknown) => api(`/projects/${id}`, { method: "PATCH", body });
  const hit = (m: Member) => matches(`${m.name} ${m.username} ${m.roles.join(" ")}`, find);
  const pair = (userId: string) => act.mutate(async () => setOpen({ kind: "pair", code: (await post<{ code: string }>(`/projects/${id}/pair`, { userId })).code }));
  return (
    <Load q={q}>{(p) => { const tab = p.demo && chosen === "notify" ? "people" : chosen; return <>
      <PageHead title={t("สิทธิ์และเครื่อง", "Access and machines")} sub={<Meta><span>{p.name}</span>{p.demo && <DemoTag />}</Meta>} />
      <Tabs label={t("ส่วนของหน้านี้", "Sections")} value={tab} onChange={setTab} tabs={[["people", t("คน", "People"), p.members.length], ["machines", t("เครื่อง", "Machines"), p.machines.length], ["stages", t("ขั้นตอนงาน", "Stages")], ["rules", t("กฎการอนุมัติ", "Approval rules")], ...(p.demo ? [] : [["notify", t("แจ้งเตือน", "Notifications"), p.webhooks.length] as const])]} />
      {tab === "machines" && <><Panel><Head title={t("เครื่อง", "Machines")} action={!p.demo && <BigButton onClick={() => setOpen({ kind: "whose" })}>{t("เพิ่มเครื่อง", "Add machine")}</BigButton>} />
        {!p.machines.length && <p className="py-2 text-muted-foreground">{p.demo ? t("โปรเจกต์ตัวอย่างไม่ใช้เครื่องจริง", "The sample project does not use real machines") : t("ยังไม่มีเครื่อง", "No machines yet")}</p>}
        <Paged items={p.machines} size={20}>{(rows) => rows.map((m) => <Line key={m.id} main={<Two top={m.name} sub={t(`${m.owner ? t(`ของ ${m.owner}, `, `${m.owner}'s, `) : ""}AI-DLC ${m.aidlcVersion ?? t("ไม่ทราบรุ่น", "unknown version")}, ติดต่อล่าสุด ${fmtAt(m.lastSeenAt)}`, `${m.owner ? t(`ของ ${m.owner}, `, `${m.owner}'s, `) : ""}AI-DLC ${m.aidlcVersion ?? t("ไม่ทราบรุ่น", "unknown version")}, last seen ${fmtAt(m.lastSeenAt)}`)} />}><OldConnector show={m.outdated} /><Pill text={m.online ? t("ออนไลน์", "Online") : t("ออฟไลน์", "Offline")} tone={m.online ? "ok" : "plain"} /><TextButton onClick={() => setOpen({ kind: "revoke", id: m.id, name: m.name })}>{t("ยกเลิก", "Disconnect")}</TextButton></Line>)}</Paged>
        <UpdateConnector show={p.machines.some((m) => m.outdated)} />
      </Panel></>}
      {tab === "people" && <><Panel><Head title={t("คนในโปรเจกต์", "People")} action={<div className="flex flex-wrap gap-2">{me.data?.isAdmin && <LinkButton variant="outline" href="/people">{t("จัดการบัญชี", "Manage accounts")}</LinkButton>}{p.others.length > 0 && <BigButton onClick={() => setOpen({ kind: "add" })}>{t("เพิ่มคน", "Add person")}</BigButton>}</div>} />
        {p.members.length > 8 && <div className="py-3"><Find value={find} onChange={setFind} label={t("ค้นหาชื่อหรือบทบาท", "Search name or role")} /></div>}
        {!p.members.some(hit) && <Empty title={t("ไม่พบคนที่ค้นหา", "Nobody found")} />}
        <Paged key={find} items={p.members.filter(hit)} size={20}>{(rows) => rows.map((m) => <Line key={m.id} main={<Two top={m.name} sub={`${m.username}${m.isAdmin ? t(" (ผู้ดูแล)", " (admin)") : ""}${m.disabled ? t(" ปิดบัญชีแล้ว", " Account disabled") : ""}`} />}><span>{m.roles.join(", ") || t("ดูได้อย่างเดียว", "Can only view")}</span><TextButton onClick={() => setOpen({ kind: "member", m })}>{t("แก้", "Edit")}</TextButton></Line>)}</Paged>
      </Panel></>}
      {tab === "stages" && <StagePlan p={p} />}
      {tab === "rules" && <><Panel><Head title={t("กันอนุมัติกันเอง", "Separation of duties")} />
        <Check label={t("เจ้าของงานอนุมัติงานตัวเองไม่ได้", "Owners cannot approve their own work")} sub={t("เจ้าของงานคือคนที่ agent ทำงานอยู่บนเครื่องของเขา ยังขอแก้ไขได้", "The owner is the person whose machine the agent runs on. They can still request changes")} checked={!p.policy.ownerCanApprove || p.org.lockOwner} disabled={act.isPending || p.org.lockOwner} onChange={(on) => setPolicy({ ...p.policy, ownerCanApprove: !on })} />
        <Check label={t("หนึ่งคนนับได้บทบาทเดียวต่อเรื่อง", "One person counts for one role per decision")} sub={t("ถ้าต้องผ่านสองฝ่าย ต้องเป็นคนละคน", "When two roles must approve, they must be two people")} checked={!p.policy.oneManyRoles || p.org.lockRoles} disabled={act.isPending || p.org.lockRoles} onChange={(on) => setPolicy({ ...p.policy, oneManyRoles: !on })} />
        {(p.org.lockOwner || p.org.lockRoles) && <p className="text-muted-foreground">{t("ข้อที่กดไม่ได้มาจากกฎกลาง", "Locked options come from the organisation rules")}</p>}
        {p.members.filter((m) => !m.disabled && m.roles.length).length < 2 && !(p.policy.ownerCanApprove && p.policy.oneManyRoles) && <p className="mt-1 text-wait">{t("มีคนที่อนุมัติได้ไม่ถึงสองคน บางเรื่องจะผ่านไม่ได้ เพิ่มคน หรือปิดสองข้อนี้ถ้าทำงานคนเดียว", "Fewer than two people can approve, so some decisions cannot pass. Add people, or turn both options off if you work alone")}</p>}
      </Panel>
      <Panel><Head title={t("ใครอนุมัติขั้นไหน", "Who approves each stage")} sub={t("“หรือ” คือใครคนหนึ่งก็พอ “และ” คือต้องครบทุกฝ่าย", "“or” means any one of them. “and” means all of them")} action={!p.demo && <ApplyRuleSet projectId={id} />} />
        <StageGroups extra={p.stages}>{(s, name) => { const groups = requirementsFor(s, p.rules), org = p.org.rules.find((r) => r.stage === s); return <Line key={s} main={<Two top={name} sub={<>{groups.map((g) => g.join(t(" หรือ ", " or "))).join(t(" และ ", " and "))}{org && <span className="block">{t("กฎกลางต้องมี", "Organisation rule requires")}{" "}{org.requirements.map((g) => g.join(t(" หรือ ", " or "))).join(t(" และ ", " and "))}</span>}</>} />}><TextButton aria-label={t(`แก้ผู้อนุมัติขั้น ${name}`, `Approvers for ${name}`)} onClick={() => setOpen({ kind: "rule", stage: s, groups })}>{t("แก้", "Edit")}</TextButton></Line>; }}</StageGroups>
      </Panel></>}
      {tab === "notify" && !p.demo && <Webhooks projectId={id} items={p.webhooks} />}
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          {open?.kind === "rule" && <RuleForm key={open.stage} {...open} name={p.stages.find((s) => s.slug === open.stage)?.name} busy={act.isPending} onSave={(requirements) => save(() => patch({ rule: { stage: open.stage, requirements } }))} />}
          {open?.kind === "member" && <MemberForm key={open.m.id} m={open.m} busy={act.isPending} onRemove={() => setOpen({ kind: "remove", m: open.m })} onSave={(x) => save(() => patch({ member: { userId: open.m.id, ...x } }))} />}
          {open?.kind === "add" && <AddMember others={p.others} busy={act.isPending} onSave={(member) => save(() => patch({ member }))} />}
          {open?.kind === "whose" && <Whose members={p.members.filter((m) => !m.disabled)} me={me.data?.id} busy={act.isPending} onNext={pair} />}
          {open?.kind === "remove" && <><DialogHeader><DialogTitle>{t("นำ", "Remove")}{" "}{open.m.name}{" "}{t("ออกจากโปรเจกต์?", "from the project?")}</DialogTitle><DialogDescription className="text-base">{t("จะมีผลทันที เพิ่มกลับได้ แต่เครื่องต้องจับคู่ใหม่", "Takes effect now. You can add them back, but machines must be paired again")}</DialogDescription></DialogHeader>
            <ul className="list-disc pl-5"><li>{t("ดูโปรเจกต์นี้ไม่ได้อีก", "They can no longer see this project")}</li><li>{open.m.machines ? t(`ตัดเครื่องของเขา ${open.m.machines} เครื่อง`, `Disconnects ${open.m.machines} of their machines`) : t("ไม่มีเครื่องที่ต้องตัด", "No machines to disconnect")}</li><li>{t("ผลที่เขากดแต่ agent ยังไม่ได้รับ จะไม่ถูกส่ง", "Their decisions the agent has not received will not be sent")}</li></ul>
            <BigButton disabled={act.isPending} onClick={() => save(() => patch({ member: { userId: open.m.id, roles: [], isAdmin: false, remove: true } }))}>{t("นำออก", "Remove")}</BigButton></>}
          {open?.kind === "revoke" && <><DialogHeader><DialogTitle>{t("ยกเลิกเครื่อง", "Disconnect")}{" "}{open.name}?</DialogTitle><DialogDescription className="text-base">{t("เครื่องนี้จะส่งข้อมูลและรับผลอนุมัติไม่ได้อีก ถ้าจะใช้ใหม่ต้องจับคู่อีกครั้ง", "This machine can no longer send data or receive approvals. Pair it again to use it")}</DialogDescription></DialogHeader><BigButton disabled={act.isPending} onClick={() => save(() => api(`/machines/${open.id}`, { method: "DELETE" }))}>{t("ยกเลิกเครื่องนี้", "Disconnect this machine")}</BigButton></>}
          {open?.kind === "pair" && <Pairing code={open.code} />}
        </DialogContent>
      </Dialog>
    </>; }}</Load>
  );
}
function MemberForm({ m, busy, onSave, onRemove }: { m: Member; busy: boolean; onSave: (x: { roles: string[]; isAdmin: boolean }) => void; onRemove: () => void }) {
  const [roles, setRoles] = useState(m.roles), [isAdmin, setAdmin] = useState(m.isAdmin);
  return <><DialogHeader><DialogTitle>{m.name}</DialogTitle><DialogDescription className="text-base">{t("ผู้ดูแลที่ไม่มีบทบาทจะแก้สิทธิ์ได้ แต่อนุมัติแทนไม่ได้", "An admin without a role can change access but cannot approve")}</DialogDescription></DialogHeader>
    <Checks legend={t("บทบาท", "Role")} value={roles} onChange={setRoles} /><Check label={t("เป็นผู้ดูแลโปรเจกต์", "Project admin")} checked={isAdmin} onChange={setAdmin} />
    <BigButton disabled={busy} onClick={() => onSave({ roles, isAdmin })}>{t("บันทึก", "Save")}</BigButton><BigButton variant="outline" disabled={busy} onClick={onRemove}>{t("นำออกจากโปรเจกต์", "Remove from project")}</BigButton></>;
}
function AddMember({ others, busy, onSave }: { others: ProjectAdmin["others"]; busy: boolean; onSave: (x: { userId: string; roles: string[]; isAdmin: boolean }) => void }) {
  const [userId, setUser] = useState(""), [roles, setRoles] = useState<string[]>([]), [isAdmin, setAdmin] = useState(false);
  return <><DialogHeader><DialogTitle>{t("เพิ่มคนเข้าโปรเจกต์", "Add person to project")}</DialogTitle><DialogDescription className="text-base">{t("ไม่เลือกบทบาทคือดูได้อย่างเดียว", "With no role they can only view")}</DialogDescription></DialogHeader>
    <Pick label={t("คน", "Person")} placeholder={t("เลือกคน", "Choose a person")} value={userId} options={people(others)} onChange={setUser} />
    <Checks legend={t("บทบาท", "Role")} value={roles} onChange={setRoles} /><Check label={t("เป็นผู้ดูแลโปรเจกต์", "Project admin")} checked={isAdmin} onChange={setAdmin} />
    <BigButton disabled={busy || !userId} onClick={() => onSave({ userId, roles, isAdmin })}>{t("เพิ่มเข้าโปรเจกต์", "Add to project")}</BigButton></>;
}
function Whose({ members, me, busy, onNext }: { members: Member[]; me?: string; busy: boolean; onNext: (id: string) => void }) {
  const [id, setId] = useState(members.find((m) => m.id === me)?.id ?? members[0]?.id ?? "");
  return <><DialogHeader><DialogTitle>{t("เครื่องนี้ของใคร", "Whose machine is this")}</DialogTitle><DialogDescription className="text-base">{t("ใช้บอกว่าใครเป็นเจ้าของงาน และตัดเครื่องให้เองเมื่อเขาออกจากทีม", "Shows who owns the work, and disconnects the machine when they leave the team")}</DialogDescription></DialogHeader>
    <Pick label={t("เจ้าของเครื่อง", "Machine owner")} value={id} options={people(members)} onChange={setId} /><BigButton disabled={busy || !id} onClick={() => onNext(id)}>{t("ขอรหัสจับคู่", "Get pairing code")}</BigButton></>;
}
function Pairing({ code }: { code: string }) {
  const url = window.location.origin;
  return <><DialogHeader><DialogTitle>{t("เพิ่มเครื่อง", "Add machine")}</DialogTitle><DialogDescription className="text-base">{t("รหัสใช้ได้ครั้งเดียว ภายใน 10 นาที", "The code works once, for 10 minutes")}</DialogDescription></DialogHeader>
    <ol className="grid min-w-0 list-decimal gap-3 pl-5"><li>{t("เปิดเทอร์มินัลในโฟลเดอร์โปรเจกต์ที่มี aidlc/ แล้วรันคำสั่งนี้ เปิดทิ้งไว้ระหว่างทำงาน", "Open a terminal in the project folder that has aidlc/ and run this. Keep it open while you work")}<Cmd text={`curl -fsSL ${url}/connector.mjs --create-dirs -o ${CONNECTOR} && node ${CONNECTOR} start --url ${url} --code ${code}`} /></li><li>{t("ครั้งต่อไปรันแค่นี้", "Next time, run only this")}<Cmd text={`node ${CONNECTOR} start`} /></li></ol></>;
}
