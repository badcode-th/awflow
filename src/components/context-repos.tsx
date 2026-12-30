"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Head, Line, Load, Panel, TextButton, Two } from "@/components/bits";
import { AskAgent, CONNECTOR } from "@/components/connector-help";
import { askSync } from "@/lib/agent-ask";
import { Field } from "@/components/login-form";
import { Paged } from "@/components/paged";
import { Out } from "@/components/repos";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import type { ContextRepoItem } from "@/lib/context-repos";
import { t } from "@/lib/i18n";

type Open = { name: string | null; url: string; branch: string; note: string };

/** repo ที่ไม่ได้แก้ในโปรเจกต์นี้ แต่ agent ควรอ่านประกอบ เช่น API ที่เรียกใช้ */
export function ContextRepos({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const key = ["context", projectId], q = useQuery({ queryKey: key, queryFn: () => api<ContextRepoItem[]>(`/projects/${projectId}/context`) }), qc = useQueryClient();
  const [open, setOpen] = useState<Open | null>(null);
  const act = useMutation({ mutationFn: (body: { name: string | null; repo: Omit<Open, "name"> | null }) => api(`/projects/${projectId}/context`, { method: "PATCH", body }), onError: (e) => { toast.error(e.message); }, onSuccess: () => { setOpen(null); toast.success(t("บันทึกแล้ว", "Saved")); }, onSettled: () => qc.invalidateQueries({ queryKey: key }) });
  return <Panel className="max-w-3xl"><Head title={t("Repo อ้างอิงให้ agent อ่าน", "Reference repos for the agent")} action={canEdit && <BigButton variant="outline" onClick={() => setOpen({ name: null, url: "", branch: "", note: "" })}>{t("เพิ่ม repo", "Add repo")}</BigButton>} />
    <Load q={q}>{(xs) => <>{!xs.length && <p className="py-2 text-muted-foreground">{t("ยังไม่มี ใช้กับ repo ที่ agent ควรอ่านประกอบแต่ไม่ได้แก้ เช่น API ที่เรียกใช้ หรือโค้ดกลางของทีม", "None yet. Use it for repos the agent should read but not change, such as an API you call or shared team code")}</p>}
      <Paged items={xs} size={20}>{(rows) => rows.map((r) => <Line key={r.name} main={<Two top={<Out href={r.web} quiet>{r.name}</Out>} sub={<>{r.note && <span className="block wrap-anywhere">{r.note}</span>}<span className="block wrap-anywhere">{r.url}{r.branch && ` (branch ${r.branch})`}</span></>} />}>
        {canEdit && <><TextButton aria-label={t(`แก้ ${r.name}`, `Edit ${r.name}`)} onClick={() => setOpen({ name: r.name, url: r.url, branch: r.branch ?? "", note: r.note ?? "" })}>{t("แก้", "Edit")}</TextButton>
          <TextButton aria-label={t(`ลบ ${r.name}`, `Remove ${r.name}`)} disabled={act.isPending} onClick={() => { if (confirm(t(`เอา ${r.name} ออกจากรายการ? ไฟล์ที่ดึงลงเครื่องแล้วไม่หาย`, `Remove ${r.name} from the list? Copies already on machines stay`))) act.mutate({ name: r.name, repo: null }); }}>{t("ลบ", "Remove")}</TextButton></>}</Line>)}</Paged>
      {xs.length > 0 && <div className="grid gap-1 pt-3"><p>{t("agent ถูกบอกให้ดึงเองก่อนเริ่มงานใหม่ ถ้าอยากให้ดึงตอนนี้ เจ้าของเครื่องบอก agent ได้", "The agent is told to get these before new work. To get them now, the machine owner tells the agent")}</p><AskAgent text={askSync()} label={t("ข้อความดึงของล่าสุด", "the message to get the latest")} command={`node ${CONNECTOR} context`} /></div>}</>}</Load>
    <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}><DialogContent className="sm:max-w-lg">
      {open && <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); act.mutate({ name: open.name, repo: { url: open.url, branch: open.branch, note: open.note } }); }}>
        <DialogHeader><DialogTitle>{open.name ?? t("เพิ่ม repo อ้างอิง", "Add a reference repo")}</DialogTitle><DialogDescription className="text-base">{t("ดึงด้วยสิทธิ์ Git ของแต่ละเครื่อง อย่าใส่รหัสผ่านหรือ token ในที่อยู่", "Each machine uses its own Git access. Do not put a password or token in the address")}</DialogDescription></DialogHeader>
        <Field name="context-url" label={t("ที่อยู่ repo", "Repo address")} value={open.url} maxLength={500} autoComplete="off" spellCheck={false} placeholder="git@gitlab.example.com:shop/api.git" onChange={(e) => setOpen({ ...open, url: e.target.value })} />
        <Field name="context-branch" label={t("Branch เว้นว่างได้ จะใช้ branch หลัก", "Branch, or leave empty for the main one")} required={false} value={open.branch} maxLength={200} autoComplete="off" spellCheck={false} onChange={(e) => setOpen({ ...open, branch: e.target.value })} />
        <Field name="context-note" label={t("ให้ agent ดูอะไรใน repo นี้ เว้นว่างได้", "What the agent should look for, optional")} required={false} value={open.note} maxLength={200} autoComplete="off" onChange={(e) => setOpen({ ...open, note: e.target.value })} />
        <BigButton type="submit" disabled={act.isPending || !open.url.trim()}>{t("บันทึก", "Save")}</BigButton></form>}
    </DialogContent></Dialog></Panel>;
}
