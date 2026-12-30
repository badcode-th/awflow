"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Head, Line, Load, Panel, TextButton, Two } from "@/components/bits";
import { AskAgent, CONNECTOR } from "@/components/connector-help";
import { askSync } from "@/lib/agent-ask";
import { Paged } from "@/components/paged";
import { Field } from "@/components/login-form";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { fmtAt } from "@/lib/format";
import type { DocTemplate } from "@/lib/types";
import { t } from "@/lib/i18n";

type Open = { name: string; body: string; isNew: boolean };

/** หัวข้อที่เอกสารแต่ละชนิดต้องมี AI-DLC ใช้เมื่อทีมคัดลอกไฟล์เข้าโปรเจกต์เอง */
export function DocTemplates() {
  const q = useQuery({ queryKey: ["templates"], queryFn: () => api<DocTemplate[]>("/templates") }), qc = useQueryClient();
  const [open, setOpen] = useState<Open | null>(null);
  const act = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onError: (e) => { toast.error(e.message); }, onSuccess: () => { setOpen(null); toast.success(t("บันทึกแล้ว", "Saved")); }, onSettled: () => qc.invalidateQueries({ queryKey: ["templates"] }) });
  return (
    <Panel><Head title={t("แม่แบบเอกสาร", "Document templates")} sub={t("หัวข้อที่เอกสารต้องมี agent จะเขียนตามนี้", "The sections a document must have. The agent follows them")} action={<BigButton variant="outline" onClick={() => setOpen({ name: "", body: "", isNew: true })}>{t("เพิ่มแม่แบบ", "Add template")}</BigButton>} />
      <Load q={q}>{(xs) => <>{!xs.length && <p className="py-2 text-muted-foreground">{t("ยังไม่มี", "None yet")}</p>}
        <Paged items={xs} size={20}>{(rows) => rows.map((x) => <Line key={x.name} main={<Two top={`${x.name}.md`} sub={t(`แก้ล่าสุด ${fmtAt(x.updatedAt)} โดย ${x.updatedBy}`, `Last edited ${fmtAt(x.updatedAt)} by ${x.updatedBy}`)} />}>
          <TextButton aria-label={t(`แก้ ${x.name}`, `Edit ${x.name}`)} onClick={() => setOpen({ name: x.name, body: x.body, isNew: false })}>{t("แก้", "Edit")}</TextButton>
          <TextButton aria-label={t(`ลบ ${x.name}`, `Delete ${x.name}`)} disabled={act.isPending} onClick={() => { if (confirm(t(`ลบแม่แบบ ${x.name}? ไฟล์ที่คัดลอกเข้าโปรเจกต์แล้วไม่หาย`, `Delete the template ${x.name}? Copies already in projects stay`))) act.mutate(() => api(`/templates/${x.name}`, { method: "DELETE" })); }}>{t("ลบ", "Delete")}</TextButton></Line>)}</Paged>
        {xs.length > 0 && <div className="grid gap-1 pt-3"><p>{t("นำลงโปรเจกต์: agent ดึงไฟล์มาแล้วจะถามก่อนคัดลอกเข้า AI-DLC", "To use them, the agent gets the files and asks before copying them into AI-DLC")}</p><AskAgent text={askSync()} label={t("ข้อความดึงของล่าสุด", "the message to get the latest")} command={`node ${CONNECTOR} templates`} /></div>}</>}</Load>
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        {open && <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); act.mutate(() => api(`/templates/${encodeURIComponent(open.name.trim())}`, { method: "PUT", body: { body: open.body } })); }}>
          <DialogHeader><DialogTitle>{open.isNew ? t("เพิ่มแม่แบบ", "Add template") : `${open.name}.md`}</DialogTitle><DialogDescription className="text-base">{t("เอกสารต้องมีทุกหัวข้อที่ขึ้นต้นด้วย ## ในแม่แบบนี้", "The document must have every ## heading in this template")}</DialogDescription></DialogHeader>
          {open.isNew && <Field name="template" label={t("ชื่อไฟล์เอกสาร เช่น requirements", "Document file name, such as requirements")} value={open.name} maxLength={80} pattern="[a-z0-9][a-z0-9\-]*" autoComplete="off" onChange={(e) => setOpen({ ...open, name: e.target.value })} />}
          <label className="grid gap-1.5"><span className="font-medium">{t("เนื้อหา", "Content")}</span><Textarea value={open.body} onChange={(e) => setOpen({ ...open, body: e.target.value })} rows={14} maxLength={100000} required placeholder={"## Overview\n\n## Requirements"} className="font-mono text-base md:text-[15px]" /></label>
          <BigButton type="submit" disabled={act.isPending || !open.name.trim() || !open.body.trim()}>{t("บันทึก", "Save")}</BigButton></form>}
      </DialogContent></Dialog></Panel>
  );
}
