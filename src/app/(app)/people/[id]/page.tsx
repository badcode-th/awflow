"use client";
import Link from "next/link";
import { use, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Head, Line, Load, Meta, PageHead, Panel, Pill, Two, ReadOnly } from "@/components/bits";
import { useMe } from "@/components/first-run";
import { KindField, kindOf } from "@/components/kind-field";
import { Paged, Tabs, useTab } from "@/components/paged";
import { Pick } from "@/components/pick";
import { people } from "@/lib/pick";
import { Field } from "@/components/login-form";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, post } from "@/lib/api";
import { fmtAt } from "@/lib/format";
import type { AccountDetail, DisableResult } from "@/lib/types";
import { t } from "@/lib/i18n";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useQuery({ queryKey: ["user", id], queryFn: () => api<AccountDetail>(`/users/${id}`) });
  const [tab, setTab] = useTab(["details", "work", "access"]);
  const me = useMe(), qc = useQueryClient();
  const [open, setOpen] = useState<"password" | "disable" | "totp" | null>(null);
  const act = useMutation({ mutationFn: (body: Record<string, unknown>) => api<Partial<DisableResult>>(`/users/${id}`, { method: "PATCH", body }), onError: (e) => { toast.error(e.message); }, onSettled: () => qc.invalidateQueries() });
  const save = (body: Record<string, unknown>, done = t("บันทึกแล้ว", "Saved")) => act.mutate(body, { onSuccess: () => { setOpen(null); toast.success(done); } });
  const reset = useMutation({ mutationFn: () => api(`/users/${id}/totp`, { method: "DELETE" }), onError: (e) => { toast.error(e.message); }, onSuccess: () => { setOpen(null); toast.success(t("ล้างแล้ว", "Reset")); }, onSettled: () => qc.invalidateQueries() });
  const self = me.data?.id === id;
  return (
    <Load q={q}>{(u) => <ReadOnly on={!!me.data?.isAuditor}>
      <PageHead back={{ href: "/people", label: t("บัญชีผู้ใช้", "Accounts") }} title={u.name} sub={<Meta><span>{u.username}</span><span>{u.disabledAt ? t(`ปิดบัญชีเมื่อ ${fmtAt(u.disabledAt)}`, `Disabled ${fmtAt(u.disabledAt)}`) : u.lastSeenAt ? t(`ใช้ล่าสุด ${fmtAt(u.lastSeenAt)}`, `Last used ${fmtAt(u.lastSeenAt)}`) : t("ยังไม่เคยเข้า", "Never signed in")}</span></Meta>}
        action={u.disabledAt && <BigButton disabled={act.isPending} onClick={() => save({ disabled: false, expiresOn: null }, t("เปิดบัญชีแล้ว เครื่องต้องจับคู่ใหม่", "Account enabled. Machines must be paired again"))}>{t("เปิดบัญชีอีกครั้ง", "Enable account")}</BigButton>} />
      <Tabs label={t("ส่วนของหน้านี้", "Sections")} value={tab} onChange={setTab} tabs={[["details", t("ข้อมูลบัญชี", "Details")], ["work", t("โปรเจกต์และงาน", "Projects and work"), u.projects.length], ["access", t("เครื่องและการเข้าใช้", "Machines and access")]]} />
      {tab === "details" && <Panel><Head title={t("ข้อมูลบัญชี", "Account details")} /><Edit key={`${u.name} ${u.username} ${kindOf(u)} ${u.expiresOn} ${u.email}`} u={u} self={self} busy={act.isPending} onSave={save} /></Panel>}
      {tab === "work" && <><Panel><Head title={t("โปรเจกต์", "Projects")} />
        {!u.projects.length && <p className="py-2 text-muted-foreground">{u.isAuditor ? t("ดูได้ทุกโปรเจกต์", "Can view every project") : t("ยังไม่อยู่ในโปรเจกต์ใด", "Not in any project")}</p>}
        <Paged items={u.projects} size={20}>{(rows) => rows.map((p) => <Line key={p.id} main={<Two top={p.name} sub={p.isAdmin && t("ผู้ดูแลโปรเจกต์", "Project admin")} />}><span>{p.roles.join(", ") || t("ไม่มีบทบาทอนุมัติ", "No approval role")}</span></Line>)}</Paged>
      </Panel>
      {u.openWorks.length > 0 && <OpenWorks u={u} />}</>}
      {tab === "access" && <>{u.machines.length > 0 && <Panel><Head title={t("เครื่อง", "Machines")} />{u.machines.map((m) => <Line key={m.id} main={<Two top={m.name} sub={m.project} />}><Pill text={m.online ? t("ออนไลน์", "Online") : t("ออฟไลน์", "Offline")} tone={m.online ? "ok" : "plain"} /></Line>)}</Panel>}
      <Panel><Head title={t("การเข้าใช้", "Access")} />
        {self ? <p className="py-3"><Link href="/account" className="underline underline-offset-3">{t("เปลี่ยนรหัสผ่านของคุณ", "Change your password")}</Link></p>
          : <div className="flex flex-wrap gap-3 pt-3"><BigButton variant="outline" onClick={() => setOpen("password")}>{t("ตั้งรหัสผ่านใหม่", "Set new password")}</BigButton>{u.totp && <BigButton variant="outline" onClick={() => setOpen("totp")}>{t("ล้างการยืนยันสองชั้น", "Reset two-step sign-in")}</BigButton>}{!u.disabledAt && <BigButton variant="outline" className="text-bad" onClick={() => setOpen("disable")}>{t("ปิดบัญชี", "Disable account")}</BigButton>}</div>}
      </Panel></>}
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        {open === "password" && <><DialogHeader><DialogTitle>{t("ตั้งรหัสผ่านใหม่ให้", "New password for")}{" "}{u.name}</DialogTitle><DialogDescription className="text-base">{t("เขาจะถูกออกจากระบบทุกที่ และต้องเข้าใหม่ด้วยรหัสนี้", "They will be signed out everywhere and must sign in with this password")}</DialogDescription></DialogHeader>
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save({ password: new FormData(e.currentTarget).get("password") }, t("ตั้งรหัสผ่านใหม่แล้ว", "New password set")); }}><Field name="password" label={t("รหัสผ่านใหม่ อย่างน้อย 10 ตัว", "New password, at least 10 characters")} type="password" minLength={10} autoComplete="new-password" /><BigButton type="submit" disabled={act.isPending}>{t("ตั้งรหัสผ่าน", "Set password")}</BigButton></form></>}
        {open === "totp" && <><DialogHeader><DialogTitle>{t("ล้างการยืนยันสองชั้นของ", "Reset two-step sign-in for")}{" "}{u.name}?</DialogTitle><DialogDescription className="text-base">{t("ใช้เมื่อเขาทำมือถือหาย ตรวจให้แน่ใจว่าเป็นตัวเขาจริง เขาจะถูกออกจากระบบทุกที่ และเข้าได้ด้วยรหัสผ่านอย่างเดียวจนกว่าจะตั้งใหม่", "For a lost phone. Make sure it is really them. They will be signed out everywhere, and can sign in with only a password until they set it up again")}</DialogDescription></DialogHeader><BigButton disabled={reset.isPending} onClick={() => reset.mutate()}>{t("ล้าง", "Reset")}</BigButton></>}
        {open === "disable" && <><DialogHeader><DialogTitle>{t("ปิดบัญชี", "Disable account")}{" "}{u.name}?</DialogTitle><DialogDescription className="text-base">{t("มีผลทันที เปิดใหม่ได้ภายหลัง แต่เครื่องต้องจับคู่ใหม่", "Takes effect now. You can enable it later, but machines must be paired again")}</DialogDescription></DialogHeader>
          <ul className="list-disc pl-5">
            <li>{u.sessions ? t(`ออกจากระบบ ${u.sessions} ที่`, `Signs out ${u.sessions} sessions`) : t("ไม่ได้เข้าใช้อยู่", "Not signed in")}</li>
            <li>{u.machines.length ? t(`ตัดเครื่อง ${u.machines.map((m) => m.name).join(", ")} งานที่รอส่งไปเครื่องนี้จะค้างจนกว่าจะจับคู่ใหม่`, `Disconnects ${u.machines.map((m) => m.name).join(", ")}. Work queued for these machines waits until they are paired again`) : t("ไม่มีเครื่องที่ต้องตัด", "No machines to disconnect")}</li>
            <li>{u.waiting ? t(`หยุดผลที่เขากดแต่ agent ยังไม่ได้รับ ${u.waiting} รายการ`, `Stops ${u.waiting} decisions the agent has not received`) : t("ไม่มีผลที่ค้างส่ง", "Nothing waiting to be sent")}</li>
            {u.openWorks.length > 0 && <li>{t(`มีงานยังไม่เสร็จ ${u.openWorks.length} งาน ส่งต่อให้คนอื่นได้ในส่วนโปรเจกต์และงาน ทั้งก่อนและหลังปิดบัญชี`, `Has ${u.openWorks.length} unfinished pieces of work. You can hand them over under Projects and work, before or after`)}</li>}
            {u.soleAdminOf.length > 0 && <li>{t("คุณจะเป็นผู้ดูแลแทนใน", "You will take over as admin of")}{" "}{u.soleAdminOf.map((p) => p.name).join(", ")}</li>}
          </ul>
          <p className="text-muted-foreground">{t("ประวัติการอนุมัติยังเป็นชื่อเดิม", "The approval history keeps their name")}</p>
          <BigButton disabled={act.isPending} onClick={() => save({ disabled: true }, t("ปิดบัญชีแล้ว", "Account disabled"))}>{t("ปิดบัญชี", "Disable account")}</BigButton></>}
      </DialogContent></Dialog>
    </ReadOnly>}</Load>
  );
}
function Edit({ u, self, busy, onSave }: { u: AccountDetail; self: boolean; busy: boolean; onSave: (b: Record<string, unknown>) => void }) {
  return (
    <form className="grid max-w-sm gap-4 pt-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget), kind = f.get("kind") ?? kindOf(u); onSave({ name: f.get("name"), username: f.get("username"), email: String(f.get("email")).trim() || null, isAdmin: kind === "admin", isAuditor: kind === "auditor", ...(!u.disabledAt && { expiresOn: f.get("expiresOn") || null }) }); }}>
      <Field name="name" label={t("ชื่อที่แสดง", "Display name")} defaultValue={u.name} maxLength={60} /><Field name="username" label={t("ชื่อผู้ใช้", "Username")} defaultValue={u.username} maxLength={60} autoComplete="off" />
      <Field name="email" label={t("อีเมล เว้นว่างได้", "Email, optional")} type="email" required={false} defaultValue={u.email ?? ""} maxLength={200} autoComplete="off" />
      <KindField value={kindOf(u)} disabled={self} />
      {!u.disabledAt && <Field name="expiresOn" label={t("ใช้ได้ถึงวันที่ เว้นว่างได้", "Works until, optional")} type="date" required={false} defaultValue={u.expiresOn ?? ""} />}
      <BigButton type="submit" className="justify-self-start" disabled={busy}>{t("บันทึก", "Save")}</BigButton>
    </form>
  );
}
/** งานที่คนนี้ยังดูแลอยู่ ส่งต่อให้คนในโปรเจกต์เดียวกันได้ */
function OpenWorks({ u }: { u: AccountDetail }) {
  const qc = useQueryClient();
  const give = useMutation({ mutationFn: ({ work, userId }: { work: string; userId: string | null }) => post(`/works/${work}/responsible`, { userId }), onError: (e) => { toast.error(e.message); }, onSuccess: () => { toast.success(t("ส่งต่องานแล้ว", "Work handed over")); }, onSettled: () => qc.invalidateQueries() });
  return (
    <Panel><Head title={t("งานที่ยังไม่เสร็จ", "Unfinished work")} />
      <Paged items={u.openWorks} size={20}>{(rows) => rows.map((w) => <Line key={w.id} main={<Two top={<Link href={`/works/${w.id}`} className="underline decoration-zinc-300 underline-offset-4">{w.label}</Link>} sub={w.project} />}>
        <Pick className="w-56 max-md:w-full" disabled={give.isPending} label={t("คนดูแล", "Responsible")} value={w.candidates.some((c) => c.id === w.responsibleId) ? w.responsibleId : "none"} options={[{ id: "none", name: t("ยังไม่ส่งต่อ", "Not handed over") }, ...people(w.candidates)]} onChange={(v) => give.mutate({ work: w.id, userId: v === "none" ? null : v })} /></Line>)}</Paged>
    </Panel>
  );
}
