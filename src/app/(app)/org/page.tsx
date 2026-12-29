"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Head, Line, Load, PageHead, Panel, TextButton, Two } from "@/components/bits";
import { Roles } from "@/components/roles";
import { RuleForm } from "@/components/rule-form";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { STAGE_SLUGS, stageName } from "@/lib/stages";
import type { OrgRules } from "@/lib/types";
import { t } from "@/lib/i18n";

export default function Page() {
  const q = useQuery({ queryKey: ["org"], queryFn: () => api<OrgRules>("/org") });
  const qc = useQueryClient();
  const [stage, setStage] = useState<string | null>(null);
  const save = useMutation({ mutationFn: (body: OrgRules) => api("/org", { method: "PATCH", body }), onError: (e) => { toast.error(e.message); }, onSuccess: () => { setStage(null); toast.success(t("บันทึกแล้ว", "Saved")); }, onSettled: () => qc.invalidateQueries() });
  return (
    <Load q={q}>{(o) => {
      const rule = o.rules.find((r) => r.stage === stage), others = o.rules.filter((r) => r.stage !== stage);
      return <>
        <PageHead title={t("กฎกลาง", "Organisation rules")} sub={<p className="text-muted-foreground">{t("ใช้กับทุกโปรเจกต์ โปรเจกต์เพิ่มให้เข้มขึ้นได้ แต่ลดไม่ได้", "Apply to every project. A project can be stricter, never looser")}</p>} />
        <Panel><Head title={t("กันอนุมัติกันเอง", "Separation of duties")} />
          <Check label={t("ห้ามเจ้าของงานอนุมัติงานตัวเองทุกโปรเจกต์", "Owners cannot approve their own work in any project")} checked={o.lockOwner} disabled={save.isPending} onChange={(lockOwner) => save.mutate({ ...o, lockOwner })} />
          <Check label={t("หนึ่งคนนับได้บทบาทเดียวต่อเรื่องทุกโปรเจกต์", "One person counts for one role per decision in every project")} checked={o.lockRoles} disabled={save.isPending} onChange={(lockRoles) => save.mutate({ ...o, lockRoles })} />
        </Panel>
        <Panel><Head title={t("ผู้อนุมัติที่ทุกโปรเจกต์ต้องมี", "Approvers every project must have")} />
          {STAGE_SLUGS.map((s) => { const r = o.rules.find((x) => x.stage === s); return <Line key={s} main={<Two top={stageName(s)} sub={r ? r.requirements.map((g) => g.join(t(" หรือ ", " or "))).join(t(" และ ", " and ")) : t("ให้แต่ละโปรเจกต์กำหนดเอง", "Each project decides")} />}><TextButton aria-label={t(`ตั้งกฎกลางขั้น ${stageName(s)}`, `Organisation rule for ${stageName(s)}`)} onClick={() => setStage(s)}>{r ? t("แก้", "Edit") : t("ตั้งกฎ", "Set rule")}</TextButton></Line>; })}
        </Panel>
        <Roles />
        <Dialog open={!!stage} onOpenChange={(x) => !x && setStage(null)}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          {stage && <RuleForm key={stage} stage={stage} groups={rule?.requirements ?? [[]]} busy={save.isPending} onSave={(requirements) => save.mutate({ ...o, rules: [...others, { stage, requirements }] })} onClear={rule && (() => save.mutate({ ...o, rules: others }))} />}
        </DialogContent></Dialog>
      </>;
    }}</Load>
  );
}
