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

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useQuery({ queryKey: ["user", id], queryFn: () => api<AccountDetail>(`/users/${id}`) });
  const me = useMe(), qc = useQueryClient();
  const [open, setOpen] = useState<"password" | "disable" | null>(null);
  const act = useMutation({ mutationFn: (body: Record<string, unknown>) => api<Partial<DisableResult>>(`/users/${id}`, { method: "PATCH", body }), onError: (e) => { toast.error(e.message); }, onSettled: () => qc.invalidateQueries() });
  const save = (body: Record<string, unknown>, done = "บันทึกแล้ว") => act.mutate(body, { onSuccess: () => { setOpen(null); toast.success(done); } });
  const self = me.data?.id === id;
  return (
    <Load q={q}>{(u) => <>
      <PageHead back={{ href: "/people", label: "บัญชีผู้ใช้" }} title={u.name} sub={<Meta><span>{u.username}</span><span>{u.disabledAt ? `ปิดบัญชีเมื่อ ${fmtAt(u.disabledAt)}` : u.lastSeenAt ? `ใช้ล่าสุด ${fmtAt(u.lastSeenAt)}` : "ยังไม่เคยเข้า"}</span></Meta>}
        action={u.disabledAt && <BigButton disabled={act.isPending} onClick={() => save({ disabled: false }, "เปิดบัญชีแล้ว เครื่องต้องจับคู่ใหม่")}>เปิดบัญชีอีกครั้ง</BigButton>} />
      <Panel><Head title="ข้อมูลบัญชี" /><Edit key={`${u.name} ${u.username} ${u.isAdmin}`} u={u} self={self} busy={act.isPending} onSave={save} /></Panel>
      <Panel><Head title="โปรเจกต์" />
        {!u.projects.length && <p className="py-2 text-muted-foreground">ยังไม่อยู่ในโปรเจกต์ใด</p>}
        {u.projects.map((p) => <Line key={p.id} main={<Two top={p.name} sub={p.isAdmin && "ผู้ดูแลโปรเจกต์"} />}><span>{p.roles.join(", ") || "ไม่มีบทบาทอนุมัติ"}</span></Line>)}
      </Panel>
      {u.machines.length > 0 && <Panel><Head title="เครื่อง" />{u.machines.map((m) => <Line key={m.id} main={<Two top={m.name} sub={m.project} />}><Pill text={m.online ? "ออนไลน์" : "ออฟไลน์"} tone={m.online ? "ok" : "plain"} /></Line>)}</Panel>}
      <Panel><Head title="การเข้าใช้" />
        {self ? <p className="py-3"><Link href="/account" className="underline underline-offset-3">เปลี่ยนรหัสผ่านของคุณ</Link></p>
          : <div className="flex flex-wrap gap-3 pt-3"><BigButton variant="outline" onClick={() => setOpen("password")}>ตั้งรหัสผ่านใหม่</BigButton>{!u.disabledAt && <BigButton variant="outline" className="text-bad" onClick={() => setOpen("disable")}>ปิดบัญชี</BigButton>}</div>}
      </Panel>
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        {open === "password" && <><DialogHeader><DialogTitle>ตั้งรหัสผ่านใหม่ให้ {u.name}</DialogTitle><DialogDescription className="text-base">เขาจะถูกออกจากระบบทุกที่ และต้องเข้าใหม่ด้วยรหัสนี้</DialogDescription></DialogHeader>
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save({ password: new FormData(e.currentTarget).get("password") }, "ตั้งรหัสผ่านใหม่แล้ว"); }}><Field name="password" label="รหัสผ่านใหม่ อย่างน้อย 10 ตัว" type="password" minLength={10} autoComplete="new-password" /><BigButton type="submit" disabled={act.isPending}>ตั้งรหัสผ่าน</BigButton></form></>}
        {open === "disable" && <><DialogHeader><DialogTitle>ปิดบัญชี {u.name}?</DialogTitle><DialogDescription className="text-base">มีผลทันที เปิดใหม่ได้ภายหลัง แต่เครื่องต้องจับคู่ใหม่</DialogDescription></DialogHeader>
          <ul className="list-disc pl-5">
            <li>{u.sessions ? `ออกจากระบบ ${u.sessions} ที่` : "ไม่ได้เข้าใช้อยู่"}</li>
            <li>{u.machines.length ? `ตัดเครื่อง ${u.machines.map((m) => m.name).join(", ")} งานที่รอส่งไปเครื่องนี้จะค้างจนกว่าจะจับคู่ใหม่` : "ไม่มีเครื่องที่ต้องตัด"}</li>
            <li>{u.waiting ? `หยุดผลที่เขากดแต่ agent ยังไม่ได้รับ ${u.waiting} รายการ` : "ไม่มีผลที่ค้างส่ง"}</li>
            {u.soleAdminOf.length > 0 && <li>คุณจะเป็นผู้ดูแลแทนใน {u.soleAdminOf.map((p) => p.name).join(", ")}</li>}
          </ul>
          <p className="text-muted-foreground">ประวัติการอนุมัติยังเป็นชื่อเดิม</p>
          <BigButton disabled={act.isPending} onClick={() => save({ disabled: true }, "ปิดบัญชีแล้ว")}>ปิดบัญชี</BigButton></>}
      </DialogContent></Dialog>
    </>}</Load>
  );
}
function Edit({ u, self, busy, onSave }: { u: AccountDetail; self: boolean; busy: boolean; onSave: (b: Record<string, unknown>) => void }) {
  const [isAdmin, setAdmin] = useState(u.isAdmin);
  return (
    <form className="grid max-w-sm gap-4 pt-4" onSubmit={(e) => { e.preventDefault(); onSave({ ...Object.fromEntries(new FormData(e.currentTarget)), isAdmin }); }}>
      <Field name="name" label="ชื่อที่แสดง" defaultValue={u.name} maxLength={60} /><Field name="username" label="ชื่อผู้ใช้" defaultValue={u.username} maxLength={60} autoComplete="off" />
      <Check label="เป็นผู้ดูแลระบบ" sub={self ? "ถอนสิทธิ์ของตัวเองไม่ได้" : "จัดการบัญชีและเพิ่มโปรเจกต์ได้"} checked={isAdmin} disabled={self} onChange={setAdmin} />
      <BigButton type="submit" className="justify-self-start" disabled={busy}>บันทึก</BigButton>
    </form>
  );
}
