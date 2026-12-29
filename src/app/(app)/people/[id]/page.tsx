"use client";
import Link from "next/link";
import { use, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Check, Head, Line, Load, Meta, PageHead, Panel, Pill, Two } from "@/components/bits";
import { useMe } from "@/components/first-run";
import { Field } from "@/components/login-form";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { fmtAt } from "@/lib/format";
import type { AccountDetail, DisableResult } from "@/lib/types";
import { t } from "@/lib/i18n";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useQuery({ queryKey: ["user", id], queryFn: () => api<AccountDetail>(`/users/${id}`) });
  const me = useMe(), qc = useQueryClient();
  const [open, setOpen] = useState<"password" | "disable" | null>(null);
  const act = useMutation({ mutationFn: (body: Record<string, unknown>) => api<Partial<DisableResult>>(`/users/${id}`, { method: "PATCH", body }), onError: (e) => { toast.error(e.message); }, onSettled: () => qc.invalidateQueries() });
  const save = (body: Record<string, unknown>, done = t("บันทึกแล้ว", "Saved")) => act.mutate(body, { onSuccess: () => { setOpen(null); toast.success(done); } });
  const self = me.data?.id === id;
  return (
    <Load q={q}>{(u) => <>
      <PageHead back={{ href: "/people", label: t("บัญชีผู้ใช้", "Accounts") }} title={u.name} sub={<Meta><span>{u.username}</span><span>{u.disabledAt ? t(`ปิดบัญชีเมื่อ ${fmtAt(u.disabledAt)}`, `Disabled ${fmtAt(u.disabledAt)}`) : u.lastSeenAt ? t(`ใช้ล่าสุด ${fmtAt(u.lastSeenAt)}`, `Last used ${fmtAt(u.lastSeenAt)}`) : t("ยังไม่เคยเข้า", "Never signed in")}</span></Meta>}
        action={u.disabledAt && <BigButton disabled={act.isPending} onClick={() => save({ disabled: false }, t("เปิดบัญชีแล้ว เครื่องต้องจับคู่ใหม่", "Account enabled. Machines must be paired again"))}>{t("เปิดบัญชีอีกครั้ง", "Enable account")}</BigButton>} />
      <Panel><Head title={t("ข้อมูลบัญชี", "Account details")} /><Edit key={`${u.name} ${u.username} ${u.isAdmin}`} u={u} self={self} busy={act.isPending} onSave={save} /></Panel>
      <Panel><Head title={t("โปรเจกต์", "Projects")} />
        {!u.projects.length && <p className="py-2 text-muted-foreground">{t("ยังไม่อยู่ในโปรเจกต์ใด", "Not in any project")}</p>}
        {u.projects.map((p) => <Line key={p.id} main={<Two top={p.name} sub={p.isAdmin && t("ผู้ดูแลโปรเจกต์", "Project admin")} />}><span>{p.roles.join(", ") || t("ไม่มีบทบาทอนุมัติ", "No approval role")}</span></Line>)}
      </Panel>
      {u.machines.length > 0 && <Panel><Head title={t("เครื่อง", "Machines")} />{u.machines.map((m) => <Line key={m.id} main={<Two top={m.name} sub={m.project} />}><Pill text={m.online ? t("ออนไลน์", "Online") : t("ออฟไลน์", "Offline")} tone={m.online ? "ok" : "plain"} /></Line>)}</Panel>}
      <Panel><Head title={t("การเข้าใช้", "Access")} />
        {self ? <p className="py-3"><Link href="/account" className="underline underline-offset-3">{t("เปลี่ยนรหัสผ่านของคุณ", "Change your password")}</Link></p>
          : <div className="flex flex-wrap gap-3 pt-3"><BigButton variant="outline" onClick={() => setOpen("password")}>{t("ตั้งรหัสผ่านใหม่", "Set new password")}</BigButton>{!u.disabledAt && <BigButton variant="outline" className="text-bad" onClick={() => setOpen("disable")}>{t("ปิดบัญชี", "Disable account")}</BigButton>}</div>}
      </Panel>
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        {open === "password" && <><DialogHeader><DialogTitle>{t("ตั้งรหัสผ่านใหม่ให้", "New password for")}{" "}{u.name}</DialogTitle><DialogDescription className="text-base">{t("เขาจะถูกออกจากระบบทุกที่ และต้องเข้าใหม่ด้วยรหัสนี้", "They will be signed out everywhere and must sign in with this password")}</DialogDescription></DialogHeader>
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save({ password: new FormData(e.currentTarget).get("password") }, t("ตั้งรหัสผ่านใหม่แล้ว", "New password set")); }}><Field name="password" label={t("รหัสผ่านใหม่ อย่างน้อย 10 ตัว", "New password, at least 10 characters")} type="password" minLength={10} autoComplete="new-password" /><BigButton type="submit" disabled={act.isPending}>{t("ตั้งรหัสผ่าน", "Set password")}</BigButton></form></>}
        {open === "disable" && <><DialogHeader><DialogTitle>{t("ปิดบัญชี", "Disable account")}{" "}{u.name}?</DialogTitle><DialogDescription className="text-base">{t("มีผลทันที เปิดใหม่ได้ภายหลัง แต่เครื่องต้องจับคู่ใหม่", "Takes effect now. You can enable it later, but machines must be paired again")}</DialogDescription></DialogHeader>
          <ul className="list-disc pl-5">
            <li>{u.sessions ? t(`ออกจากระบบ ${u.sessions} ที่`, `Signs out ${u.sessions} sessions`) : t("ไม่ได้เข้าใช้อยู่", "Not signed in")}</li>
            <li>{u.machines.length ? t(`ตัดเครื่อง ${u.machines.map((m) => m.name).join(", ")} งานที่รอส่งไปเครื่องนี้จะค้างจนกว่าจะจับคู่ใหม่`, `Disconnects ${u.machines.map((m) => m.name).join(", ")}. Work queued for these machines waits until they are paired again`) : t("ไม่มีเครื่องที่ต้องตัด", "No machines to disconnect")}</li>
            <li>{u.waiting ? t(`หยุดผลที่เขากดแต่ agent ยังไม่ได้รับ ${u.waiting} รายการ`, `Stops ${u.waiting} decisions the agent has not received`) : t("ไม่มีผลที่ค้างส่ง", "Nothing waiting to be sent")}</li>
            {u.soleAdminOf.length > 0 && <li>{t("คุณจะเป็นผู้ดูแลแทนใน", "You will take over as admin of")}{" "}{u.soleAdminOf.map((p) => p.name).join(", ")}</li>}
          </ul>
          <p className="text-muted-foreground">{t("ประวัติการอนุมัติยังเป็นชื่อเดิม", "The approval history keeps their name")}</p>
          <BigButton disabled={act.isPending} onClick={() => save({ disabled: true }, t("ปิดบัญชีแล้ว", "Account disabled"))}>{t("ปิดบัญชี", "Disable account")}</BigButton></>}
      </DialogContent></Dialog>
    </>}</Load>
  );
}
function Edit({ u, self, busy, onSave }: { u: AccountDetail; self: boolean; busy: boolean; onSave: (b: Record<string, unknown>) => void }) {
  const [isAdmin, setAdmin] = useState(u.isAdmin);
  return (
    <form className="grid max-w-sm gap-4 pt-4" onSubmit={(e) => { e.preventDefault(); onSave({ ...Object.fromEntries(new FormData(e.currentTarget)), isAdmin }); }}>
      <Field name="name" label={t("ชื่อที่แสดง", "Display name")} defaultValue={u.name} maxLength={60} /><Field name="username" label={t("ชื่อผู้ใช้", "Username")} defaultValue={u.username} maxLength={60} autoComplete="off" />
      <Check label={t("เป็นผู้ดูแลระบบ", "System admin")} sub={self ? t("ถอนสิทธิ์ของตัวเองไม่ได้", "You cannot remove your own admin access") : t("จัดการบัญชีและเพิ่มโปรเจกต์ได้", "Can manage accounts and add projects")} checked={isAdmin} disabled={self} onChange={setAdmin} />
      <BigButton type="submit" className="justify-self-start" disabled={busy}>{t("บันทึก", "Save")}</BigButton>
    </form>
  );
}
