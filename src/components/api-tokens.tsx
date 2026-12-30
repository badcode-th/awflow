"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Check, Head, Line, Load, Panel, TextButton, Two } from "@/components/bits";
import { PickMany } from "@/components/pick";
import { Paged } from "@/components/paged";
import { Field } from "@/components/login-form";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, post } from "@/lib/api";
import { fmtAt } from "@/lib/format";
import type { ApiToken, ProjectItem } from "@/lib/types";
import { t } from "@/lib/i18n";

/** รหัสให้โปรแกรมอื่นอ่านข้อมูลผ่าน /api/v1 อนุมัติแทนคนไม่ได้ */
export function ApiTokens() {
  const q = useQuery({ queryKey: ["tokens"], queryFn: () => api<ApiToken[]>("/tokens") }), projects = useQuery({ queryKey: ["projects"], queryFn: () => api<ProjectItem[]>("/projects") }), qc = useQueryClient();
  const [open, setOpen] = useState<"new" | { token: string } | null>(null), [every, setEvery] = useState(true), [picked, setPicked] = useState<string[]>([]);
  const act = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onError: (e) => { toast.error(e.message); }, onSettled: () => qc.invalidateQueries({ queryKey: ["tokens"] }) });
  const name = (id: string) => projects.data?.find((p) => p.id === id)?.name ?? t("โปรเจกต์อื่น", "Another project");
  return (
    <Panel><Head title={t("รหัส API", "API tokens")} sub={t("ให้โปรแกรมอื่นอ่านข้อมูลได้ แต่อนุมัติไม่ได้", "Lets other programs read data. They cannot approve")} action={<BigButton variant="outline" onClick={() => { setEvery(true); setPicked([]); setOpen("new"); }}>{t("สร้างรหัส", "Create token")}</BigButton>} />
      <Load q={q}>{(xs) => <>{!xs.length && <p className="py-2 text-muted-foreground">{t("ยังไม่มี", "None yet")}</p>}
        <Paged items={xs} size={20}>{(rows) => rows.map((x) => <Line key={x.id} main={<Two top={x.name} sub={[x.projectIds ? x.projectIds.map(name).join(", ") : t("ทุกโปรเจกต์", "All projects"), x.lastUsedAt ? t(`ใช้ล่าสุด ${fmtAt(x.lastUsedAt)}`, `last used ${fmtAt(x.lastUsedAt)}`) : t("ยังไม่เคยใช้", "never used"), x.expiresOn && t(`ใช้ได้ถึง ${x.expiresOn}`, `works until ${x.expiresOn}`)].filter(Boolean).join(", ")} />}>
          <TextButton aria-label={t(`ยกเลิก ${x.name}`, `Revoke ${x.name}`)} disabled={act.isPending} onClick={() => { if (confirm(t(`ยกเลิกรหัส ${x.name}? โปรแกรมที่ใช้อยู่จะอ่านไม่ได้ทันที`, `Revoke ${x.name}? Programs that use it stop working at once`))) act.mutate(() => api(`/tokens/${x.id}`, { method: "DELETE" })); }}>{t("ยกเลิก", "Revoke")}</TextButton></Line>)}</Paged></>}</Load>
      <p className="pt-3"><a href="/api/v1/openapi.json" target="_blank" rel="noreferrer" className="underline underline-offset-3">{t("คำอธิบาย API (OpenAPI)", "API description (OpenAPI)")}</a></p>
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}><DialogContent className="sm:max-w-md">
        {open === "new" && <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); act.mutate(async () => setOpen({ token: (await post<{ token: string }>("/tokens", { name: f.get("name"), expiresOn: f.get("expiresOn") || null, projectIds: every ? null : picked })).token })); }}>
          <DialogHeader><DialogTitle>{t("สร้างรหัส API", "Create API token")}</DialogTitle><DialogDescription className="text-base">{t("อ่านได้อย่างเดียว", "Read only")}</DialogDescription></DialogHeader>
          <Field name="name" label={t("ใช้กับอะไร", "What is it for")} maxLength={80} /><div><Check label={t("อ่านได้ทุกโปรเจกต์ รวมที่เพิ่มภายหลัง", "Can read every project, including ones added later")} checked={every} onChange={setEvery} />
            {!every && <PickMany label={t("อ่านได้เฉพาะโปรเจกต์", "Can read only these projects")} placeholder={t("เลือกโปรเจกต์", "Choose projects")} value={picked} options={(projects.data ?? []).filter((p) => !p.demo).map((p) => ({ id: p.id, name: p.name }))} onChange={setPicked} />}</div>
          <Field name="expiresOn" label={t("ใช้ได้ถึงวันที่ เว้นว่างได้", "Works until, optional")} type="date" required={false} /><BigButton type="submit" disabled={act.isPending || (!every && !picked.length)}>{t("สร้าง", "Create")}</BigButton></form>}
        {open && open !== "new" && <><DialogHeader><DialogTitle>{t("คัดลอกรหัสนี้ไว้", "Copy this token now")}</DialogTitle><DialogDescription className="text-base">{t("จะไม่แสดงอีก", "It is not shown again")}</DialogDescription></DialogHeader><code className="block rounded-sm bg-muted p-3 font-mono text-sm wrap-anywhere select-all">{open.token}</code><BigButton onClick={() => setOpen(null)}>{t("เก็บแล้ว", "I saved it")}</BigButton></>}
      </DialogContent></Dialog></Panel>
  );
}
