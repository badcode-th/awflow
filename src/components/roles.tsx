"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Head, Line, Load, Panel, TextButton } from "@/components/bits";
import { Paged } from "@/components/paged";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, post } from "@/lib/api";
import type { OrgRole } from "@/lib/types";
import { t } from "@/lib/i18n";

type Op = { op: "add"; name: string } | { op: "rename"; from: string; name: string } | { op: "remove"; name: string };

export function Roles() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["roles"], queryFn: () => api<OrgRole[]>("/org/roles") });
  const [open, setOpen] = useState<{ from: string | null } | null>(null), [name, setName] = useState("");
  const act = useMutation({ mutationFn: (b: Op) => post("/org/roles", b), onError: (e) => { toast.error(e.message); }, onSuccess: () => setOpen(null), onSettled: () => qc.invalidateQueries() });
  const start = (from: string | null) => { setName(from ?? ""); setOpen({ from }); };
  return (
    <Panel><Head title={t("บทบาท", "Roles")} sub={t("ใช้ร่วมกันทุกโปรเจกต์", "Shared by all projects")} action={<BigButton variant="outline" onClick={() => start(null)}>{t("เพิ่มบทบาท", "Add role")}</BigButton>} />
      <Load q={q}>{(rs) => <><Paged items={rs} size={20}>{(rows) => rows.map((r) => <Line key={r.name} main={<span className="font-medium">{r.name}</span>}>
        <TextButton aria-label={t(`เปลี่ยนชื่อ ${r.name}`, `Rename ${r.name}`)} onClick={() => start(r.name)}>{t("เปลี่ยนชื่อ", "Rename")}</TextButton>
        {r.used === 0 ? <TextButton aria-label={t(`ลบ ${r.name}`, `Delete ${r.name}`)} disabled={act.isPending} onClick={() => act.mutate({ op: "remove", name: r.name })}>{t("ลบ", "Delete")}</TextButton> : <span className="px-3 text-muted-foreground">{t("ใช้อยู่", "Used in")}{" "}{r.used}{" "}{t("ที่", "places")}</span>}</Line>)}</Paged></>}</Load>
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}><DialogContent className="sm:max-w-md">
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); act.mutate(open?.from ? { op: "rename", from: open.from, name } : { op: "add", name }); }}>
          <DialogHeader><DialogTitle>{open?.from ? t(`เปลี่ยนชื่อ ${open.from}`, `Rename ${open.from}`) : t("เพิ่มบทบาท", "Add role")}</DialogTitle><DialogDescription className="text-base">{open?.from ? t("คนและกฎที่ใช้บทบาทนี้จะเปลี่ยนตาม ประวัติเดิมยังเป็นชื่อเดิม", "People and rules with this role change too. Past history keeps the old name") : t("เพิ่มแล้วจึงเลือกให้คนและกฎได้", "You can then give it to people and rules")}</DialogDescription></DialogHeader>
          <label className="grid gap-1 font-medium">{t("ชื่อบทบาท", "Role name")}<Input required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} className="h-11 text-base md:h-10" /></label>
          <BigButton type="submit" disabled={act.isPending || !name.trim() || name === open?.from}>{t("บันทึก", "Save")}</BigButton></form>
      </DialogContent></Dialog>
    </Panel>
  );
}
