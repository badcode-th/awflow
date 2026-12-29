"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Head, Line, Load, PageHead, Panel, TextButton, Two } from "@/components/bits";
import { RuleForm } from "@/components/rule-form";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { STAGE_SLUGS, stageName } from "@/lib/stages";
import type { OrgRules } from "@/lib/types";

export default function Page() {
  const q = useQuery({ queryKey: ["org"], queryFn: () => api<OrgRules>("/org") });
  const qc = useQueryClient();
  const [stage, setStage] = useState<string | null>(null);
  const save = useMutation({ mutationFn: (body: OrgRules) => api("/org", { method: "PATCH", body }), onError: (e) => { toast.error(e.message); }, onSuccess: () => { setStage(null); toast.success("บันทึกแล้ว"); }, onSettled: () => qc.invalidateQueries() });
  return (
    <Load q={q}>{(o) => {
      const rule = o.rules.find((r) => r.stage === stage), others = o.rules.filter((r) => r.stage !== stage);
      return <>
        <PageHead title="กฎกลาง" sub={<p className="text-muted-foreground">ใช้กับทุกโปรเจกต์ โปรเจกต์เพิ่มให้เข้มขึ้นได้ แต่ลดไม่ได้</p>} />
        <Panel><Head title="กันอนุมัติกันเอง" />
          <Check label="ห้ามเจ้าของงานอนุมัติงานตัวเองทุกโปรเจกต์" checked={o.lockOwner} disabled={save.isPending} onChange={(lockOwner) => save.mutate({ ...o, lockOwner })} />
          <Check label="หนึ่งคนนับได้บทบาทเดียวต่อเรื่องทุกโปรเจกต์" checked={o.lockRoles} disabled={save.isPending} onChange={(lockRoles) => save.mutate({ ...o, lockRoles })} />
        </Panel>
        <Panel><Head title="ผู้อนุมัติที่ทุกโปรเจกต์ต้องมี" />
          {STAGE_SLUGS.map((s) => { const r = o.rules.find((x) => x.stage === s); return <Line key={s} main={<Two top={stageName(s)} sub={r ? r.requirements.map((g) => g.join(" หรือ ")).join(" และ ") : "ให้แต่ละโปรเจกต์กำหนดเอง"} />}><TextButton aria-label={`ตั้งกฎกลางขั้น ${stageName(s)}`} onClick={() => setStage(s)}>{r ? "แก้" : "ตั้งกฎ"}</TextButton></Line>; })}
        </Panel>
        <Dialog open={!!stage} onOpenChange={(x) => !x && setStage(null)}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          {stage && <RuleForm key={stage} stage={stage} groups={rule?.requirements ?? [[]]} busy={save.isPending} onSave={(requirements) => save.mutate({ ...o, rules: [...others, { stage, requirements }] })} onClear={rule && (() => save.mutate({ ...o, rules: others }))} />}
        </DialogContent></Dialog>
      </>;
    }}</Load>
  );
}
