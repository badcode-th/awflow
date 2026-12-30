"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Line, TextButton, Two } from "@/components/bits";
import { Field } from "@/components/login-form";
import { Checks } from "@/components/rule-form";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, post } from "@/lib/api";
import { fmtAt } from "@/lib/format";
import { t } from "@/lib/i18n";

type Pending = { items: { id: string; invitedName: string; roles: string[]; expiresAt: string }[] };

export function InviteDialog({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [name, setName] = useState(""), [roles, setRoles] = useState<string[]>([]);
  const qc = useQueryClient();
  const create = useMutation({
    mutationFn: () => post<{ link: string; expiresAt: string }>(`/projects/${projectId}/invites`, { name, roles }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["invites", projectId] }),
    onError: (e) => { toast.error(e.message); },
  });
  const copy = (link: string) => navigator.clipboard.writeText(link).then(() => toast.success(t("คัดลอกแล้ว", "Copied")), () => toast.error(t("คัดลอกไม่ได้ เลือกลิงก์แล้วคัดลอกเอง", "Could not copy. Select the link and copy it")));
  if (create.data) return <><DialogHeader><DialogTitle>{t(`ลิงก์เชิญของ ${name}`, `Invite link for ${name}`)}</DialogTitle><DialogDescription className="text-base">{t(`ส่งให้เจ้าตัวเท่านั้น ใช้ได้ครั้งเดียว ถึง ${fmtAt(create.data.expiresAt)} ปิดหน้านี้แล้วจะดูลิงก์ซ้ำไม่ได้`, `Send it only to them. It works once, until ${fmtAt(create.data.expiresAt)}. You cannot see it again after closing this`)}</DialogDescription></DialogHeader>
    <Input readOnly aria-label={t("ลิงก์เชิญ", "Invite link")} value={create.data.link} onFocus={(e) => e.currentTarget.select()} className="h-11 text-base" />
    <BigButton onClick={() => copy(create.data.link)}>{t("คัดลอกลิงก์", "Copy link")}</BigButton></>;
  return <><DialogHeader><DialogTitle>{t(`เชิญคนเข้า ${projectName}`, `Invite to ${projectName}`)}</DialogTitle><DialogDescription className="text-base">{t("สำหรับคนที่ยังไม่มีบัญชี เขาตั้งรหัสผ่านเอง", "For people without an account. They set their own password")}</DialogDescription></DialogHeader>
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
      <Field name="invite-name" label={t("ชื่อ", "Name")} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="off" />
      <Checks legend={t("บทบาท", "Role")} value={roles} onChange={setRoles} />
      <BigButton type="submit" disabled={create.isPending || !name.trim()}>{t("สร้างลิงก์เชิญ", "Create invite link")}</BigButton>
    </form></>;
}

export function PendingInvites({ projectId }: { projectId: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["invites", projectId], queryFn: () => api<Pending>(`/projects/${projectId}/invites`) });
  const revoke = useMutation({
    mutationFn: (id: string) => api(`/projects/${projectId}/invites/${id}`, { method: "DELETE" }),
    onSuccess: () => { toast.success(t("ยกเลิกคำเชิญแล้ว", "Invite cancelled")); },
    onError: (e) => { toast.error(e.message); },
    onSettled: () => qc.invalidateQueries({ queryKey: ["invites", projectId] }),
  });
  if (q.error) return <p role="alert" className="mt-4 text-bad">{q.error.message}</p>;
  if (!q.data?.items.length) return null;
  return <div className="mt-4"><h3 className="font-semibold">{t("คำเชิญที่รออยู่", "Pending invites")}</h3>
    {q.data.items.map((i) => <Line key={i.id} main={<Two top={i.invitedName} sub={t(`หมดอายุ ${fmtAt(i.expiresAt)}`, `Expires ${fmtAt(i.expiresAt)}`)} />}><span>{i.roles.join(", ") || t("ดูได้อย่างเดียว", "Can only view")}</span><TextButton disabled={revoke.isPending} onClick={() => revoke.mutate(i.id)}>{t("ยกเลิก", "Cancel")}</TextButton></Line>)}
  </div>;
}
