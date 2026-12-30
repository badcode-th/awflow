"use client";
import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { MessageSquarePlus } from "lucide-react";
import { toast } from "sonner";
import { BigButton, TextButton } from "@/components/bits";
import { useMe } from "@/components/first-run";
import { blocks, Doc } from "@/components/markdown";
import { Textarea } from "@/components/ui/textarea";
import { api, post } from "@/lib/api";
import { fmtAt } from "@/lib/format";
import type { DocComment, GateDetail } from "@/lib/types";
import { t } from "@/lib/i18n";

/** เอกสารแบบแบ่งย่อหน้า กดที่ย่อหน้าไหนก็ใส่ความเห็นได้ */
export function CommentedDoc({ gate, doc, comments, open }: { gate: string; doc: GateDetail["docs"][number]; comments: DocComment[]; open: boolean }) {
  const qc = useQueryClient(), auditor = !!useMe().data?.isAuditor;
  const parts = useMemo(() => blocks(doc.text), [doc.text]);
  const [at, setAt] = useState<number | null>(null), [body, setBody] = useState("");
  const act = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onError: (e) => { toast.error(e.message); }, onSettled: () => qc.invalidateQueries({ queryKey: ["gate", gate] }) });
  const mine = comments.filter((c) => c.path === doc.path && c.sha === doc.sha);
  return (
    <div>{parts.map((text, i) => { const here = mine.filter((c) => c.block === i); return (
      <div key={i} className="group relative max-md:pointer-coarse:pr-5 md:pr-10">
        <Doc text={text} />
        {open && !auditor && at !== i && <button type="button" aria-label={t(`ใส่ความเห็นที่ย่อหน้า ${i + 1}`, `Comment on paragraph ${i + 1}`)} onClick={() => { setAt(i); setBody(""); }} className="absolute top-0 right-0 grid size-9 place-items-center rounded-md text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-muted focus-visible:opacity-100 max-md:pointer-coarse:-right-4 pointer-coarse:opacity-100"><MessageSquarePlus className="size-5" /></button>}
        {here.map((c) => <div key={c.id} className="my-3 border-l-2 border-foreground pl-3"><p className="text-[15px] text-muted-foreground">{c.name} {fmtAt(c.at)}{c.sent && t(" ส่งให้ agent แล้ว", " sent to the agent")}</p><p className="whitespace-pre-line wrap-anywhere">{c.body}</p>{c.mine && !c.sent && <TextButton className="-ml-3" disabled={act.isPending} onClick={() => act.mutate(() => api(`/comments/${c.id}`, { method: "DELETE" }))}>{t("ลบ", "Delete")}</TextButton>}</div>)}
        {at === i && <form className="my-3 grid gap-2" onSubmit={(e) => { e.preventDefault(); act.mutate(() => post(`/gates/${gate}/comments`, { path: doc.path, sha: doc.sha, block: i, body }), { onSuccess: () => setAt(null) }); }}>
          <label htmlFor="comment" className="text-[15px] text-muted-foreground">{t("ความเห็นที่ย่อหน้านี้", "Comment on this paragraph")}</label><Textarea id="comment" autoFocus required maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} className="min-h-20 text-base" />
          <div className="flex gap-3"><BigButton type="submit" disabled={act.isPending || !body.trim()}>{t("บันทึกความเห็น", "Save comment")}</BigButton><BigButton type="button" variant="outline" onClick={() => setAt(null)}>{t("ยกเลิก", "Cancel")}</BigButton></div></form>}
      </div>); })}</div>
  );
}
