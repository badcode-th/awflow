"use client";
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Head, Line, Load, Panel, TextButton, Two } from "@/components/bits";
import { Paged } from "@/components/paged";
import { Field } from "@/components/login-form";
import { Pick } from "@/components/pick";
import { RuleForm } from "@/components/rule-form";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, post } from "@/lib/api";
import { allStages, requirementsFor, sayRule as say, stageName, type Rule } from "@/lib/stages";
import { useStages } from "@/lib/use-stages";
import type { RuleSet } from "@/lib/types";
import { t } from "@/lib/i18n";

const useSets = () => useQuery({ queryKey: ["rule-sets"], queryFn: () => api<RuleSet[]>("/rule-sets") });
type Open = { id: string | null; name: string; rules: Rule[]; stage?: string };

/** ชุดกฎที่ตั้งครั้งเดียวแล้วให้แต่ละโปรเจกต์เลือกใช้ ย้ายไปที่อื่นเป็นไฟล์ได้ */
export function RuleSets() {
  const q = useSets(), qc = useQueryClient(), stages = allStages(useStages()), file = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const act = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onError: (e) => { toast.error(e.message); }, onSuccess: () => { setOpen(null); toast.success(t("บันทึกแล้ว", "Saved")); }, onSettled: () => qc.invalidateQueries({ queryKey: ["rule-sets"] }) });
  const read = async (f: File | undefined) => {
    if (!f) return;
    let body: unknown;
    try { body = JSON.parse(await f.text()); } catch { toast.error(t("ไฟล์นี้ไม่ใช่ชุดกฎ", "This file is not a rule set")); return; }
    act.mutate(() => post("/rule-sets/import", body));
  };
  return (
    <Panel><Head title={t("ชุดกฎ", "Rule sets")} sub={t("เป็นแม่แบบ ยังไม่มีผลจนกว่าโปรเจกต์จะกด ใช้ชุดกฎ แก้ทีหลังไม่กระทบโปรเจกต์ที่ใช้ไปแล้ว", "A template. It does nothing until a project uses it, and later edits do not change those projects")} action={<div className="flex flex-wrap gap-2"><BigButton variant="outline" onClick={() => file.current?.click()}>{t("นำเข้าไฟล์", "Import file")}</BigButton><BigButton variant="outline" onClick={() => setOpen({ id: null, name: "", rules: [] })}>{t("เพิ่มชุดกฎ", "Add rule set")}</BigButton></div>} />
      <input ref={file} type="file" accept="application/json,.json" className="sr-only" tabIndex={-1} aria-label={t("ไฟล์ชุดกฎ", "Rule set file")} onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ""; }} />
      <Load q={q}>{(xs) => <>{!xs.length && <p className="py-2 text-muted-foreground">{t("ยังไม่มี", "None yet")}</p>}
        <Paged items={xs} size={20}>{(rows) => rows.map((x) => <Line key={x.id} main={<Two top={x.name} sub={x.description ?? t(`กำหนด ${x.rules.length} ขั้น`, `Sets ${x.rules.length} ${x.rules.length === 1 ? "stage" : "stages"}`)} />}>
          {!x.builtIn && <TextButton aria-label={t(`แก้ ${x.name}`, `Edit ${x.name}`)} onClick={() => setOpen({ ...x })}>{t("แก้", "Edit")}</TextButton>}
          <a href={`/api/rule-sets/${x.id}/export`} download className="flex min-h-11 items-center px-3 underline underline-offset-3">{t("ดาวน์โหลด", "Download")}</a>
          {!x.builtIn && <TextButton aria-label={t(`ลบ ${x.name}`, `Delete ${x.name}`)} disabled={act.isPending} onClick={() => { if (confirm(t(`ลบชุดกฎ ${x.name}? โปรเจกต์ที่ใช้ไปแล้วไม่เปลี่ยน`, `Delete the rule set ${x.name}? Projects that already used it do not change`))) act.mutate(() => api(`/rule-sets/${x.id}`, { method: "DELETE" })); }}>{t("ลบ", "Delete")}</TextButton>}</Line>)}</Paged></>}</Load>
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        {open?.stage ? <RuleForm key={open.stage} stage={open.stage} name={stages.find((s) => s.slug === open.stage)?.name} groups={open.rules.find((r) => r.stage === open.stage)?.requirements ?? requirementsFor(open.stage, [])} busy={false}
          onSave={(requirements) => setOpen({ ...open, stage: undefined, rules: [...open.rules.filter((r) => r.stage !== open.stage), { stage: open.stage!, requirements }] })} />
          : open && <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); const body = { name: open.name, rules: open.rules }; act.mutate(() => (open.id ? api(`/rule-sets/${open.id}`, { method: "PATCH", body }) : post("/rule-sets", body))); }}>
            <DialogHeader><DialogTitle>{open.id ? t("แก้ชุดกฎ", "Edit rule set") : t("เพิ่มชุดกฎ", "Add rule set")}</DialogTitle><DialogDescription className="text-base">{t("ขั้นที่ไม่กำหนดใช้กฎเดิมของแต่ละโปรเจกต์", "Stages you do not set keep each project's own rules")}</DialogDescription></DialogHeader>
            <Field name="set-name" label={t("ชื่อชุดกฎ", "Rule set name")} maxLength={80} value={open.name} onChange={(e) => setOpen({ ...open, name: e.target.value })} />
            <div>{open.rules.map((r) => <Line key={r.stage} main={<Two top={stageName(r.stage, stages.find((s) => s.slug === r.stage)?.name)} sub={say(r.requirements)} />}><TextButton type="button" onClick={() => setOpen({ ...open, stage: r.stage })}>{t("แก้", "Edit")}</TextButton><TextButton type="button" onClick={() => setOpen({ ...open, rules: open.rules.filter((x) => x !== r) })}>{t("เอาออก", "Remove")}</TextButton></Line>)}</div>
            {stages.some((s) => !open.rules.some((r) => r.stage === s.slug)) && <Pick label={t("เพิ่มขั้น", "Add a stage")} placeholder={t("เลือกขั้น", "Choose a stage")} value={null} options={stages.filter((s) => !open.rules.some((r) => r.stage === s.slug)).map((s) => ({ id: s.slug, name: s.name, sub: s.slug }))} onChange={(stage) => setOpen({ ...open, stage })} />}
            <BigButton type="submit" disabled={act.isPending || !open.name.trim() || !open.rules.length}>{t("บันทึก", "Save")}</BigButton></form>}
      </DialogContent></Dialog></Panel>
  );
}

/** ปุ่มในหน้าโปรเจกต์ ไม่แสดงถ้ายังไม่มีชุดกฎ */
export function ApplyRuleSet({ projectId }: { projectId: string }) {
  const q = useSets(), qc = useQueryClient(), [open, setOpen] = useState(false), [id, setId] = useState("");
  const act = useMutation({ mutationFn: () => post(`/projects/${projectId}/rules/apply`, { ruleSetId: id }), onError: (e) => { toast.error(e.message); }, onSuccess: () => { setOpen(false); toast.success(t("ใช้ชุดกฎแล้ว", "Rule set applied")); }, onSettled: () => qc.invalidateQueries() });
  if (!q.data?.length) return null;
  return <><BigButton variant="outline" onClick={() => { setId((q.data.find((x) => x.recommended && !x.forbidden) ?? q.data.find((x) => !x.forbidden) ?? q.data[0]).id); setOpen(true); }}>{t("ใช้ชุดกฎ", "Use a rule set")}</BigButton>
    <Dialog open={open} onOpenChange={setOpen}><DialogContent className="sm:max-w-md"><DialogHeader><DialogTitle>{t("ใช้ชุดกฎกับโปรเจกต์นี้", "Use a rule set in this project")}</DialogTitle><DialogDescription className="text-base">{t("ขั้นด้านล่างจะใช้กฎชุดนี้ ขั้นอื่นคงเดิม เรื่องที่รออยู่และยังไม่มีใครกดจะใช้กฎใหม่ทันที", "The stages below get these rules. Other stages stay as they are. Applies at once to items nobody has decided yet")}</DialogDescription></DialogHeader>
      <Pick label={t("ชุดกฎ", "Rule set")} value={id} options={q.data.filter((x) => !x.forbidden)} onChange={setId} />
      <ul>{q.data.find((x) => x.id === id)?.rules.map((r) => <li key={r.stage} className="border-b py-2"><Two top={stageName(r.stage)} sub={say(r.requirements)} /></li>)}</ul>
      <BigButton disabled={act.isPending} onClick={() => act.mutate()}>{t("ใช้กฎชุดนี้", "Use these rules")}</BigButton></DialogContent></Dialog></>;
}
