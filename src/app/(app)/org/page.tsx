"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Check, Choose, Head, Line, Load, PageHead, Panel, TextButton, Two, ReadOnly } from "@/components/bits";
import { ApiTokens } from "@/components/api-tokens";
import { Roles } from "@/components/roles";
import { DocTemplates } from "@/components/doc-templates";
import { RuleSets } from "@/components/rule-sets";
import { Tabs, useTab } from "@/components/paged";
import { StageGroups } from "@/components/stage-groups";
import { RuleForm } from "@/components/rule-form";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useMe } from "@/components/first-run";
import { api } from "@/lib/api";
import { sayRule } from "@/lib/stages";
import { useStages } from "@/lib/use-stages";
import type { OrgRules } from "@/lib/types";
import { t } from "@/lib/i18n";

const IDLE = [["0", t("ไม่กำหนด", "Never")], ["15", t("15 นาที", "15 minutes")], ["60", t("1 ชั่วโมง", "1 hour")], ["480", t("8 ชั่วโมง", "8 hours")], ["1440", t("1 วัน", "1 day")]] as const;

const KEEP = [["0", t("ตลอดไป", "Forever")], ["90", t("90 วัน", "90 days")], ["365", t("1 ปี", "1 year")], ["1095", t("3 ปี", "3 years")], ["1825", t("5 ปี", "5 years")]] as const;

export default function Page() {
  const q = useQuery({ queryKey: ["org"], queryFn: () => api<OrgRules>("/org") });
  const qc = useQueryClient(), [tab, setTab] = useTab(["security", "approvers", "advanced", "roles", "templates", "api"]);
  const me = useMe(), ro = !!me.data?.isAuditor, extra = useStages(), [stage, setStage] = useState<string | null>(null);
  const save = useMutation({ mutationFn: (body: OrgRules) => api("/org", { method: "PATCH", body }), onError: (e) => { toast.error(e.message); }, onSuccess: () => { setStage(null); toast.success(t("บันทึกแล้ว", "Saved")); }, onSettled: () => qc.invalidateQueries() });
  return (
    <Load q={q}>{(o) => {
      const at = tab === "roles" ? "approvers" : tab === "templates" || tab === "api" ? "advanced" : tab;
      const rule = o.rules.find((r) => r.stage === stage), others = o.rules.filter((r) => r.stage !== stage);
      return <ReadOnly on={ro}>
        <PageHead title={t("กฎกลาง", "Organisation rules")} sub={<p className="text-muted-foreground">{t("ใช้กับทุกโปรเจกต์ โปรเจกต์เพิ่มให้เข้มขึ้นได้ แต่ลดไม่ได้", "Apply to every project. A project can be stricter, never looser")}</p>} />
        <Tabs label={t("ส่วนของหน้านี้", "Sections")} value={at} onChange={setTab} tabs={[["security", t("ความปลอดภัย", "Security")], ["approvers", t("บทบาทและผู้อนุมัติ", "Roles and approvers")], ["advanced", t("ขั้นสูง", "Advanced")]]} />
        {at === "security" && <><Panel><Head title={t("กันอนุมัติกันเอง", "Separation of duties")} />
          <Check label={t("ห้ามเจ้าของงานอนุมัติงานตัวเองทุกโปรเจกต์", "Owners cannot approve their own work in any project")} checked={o.lockOwner} disabled={save.isPending} onChange={(lockOwner) => save.mutate({ ...o, lockOwner })} />
          <Check label={t("หนึ่งคนนับได้บทบาทเดียวต่อเรื่องทุกโปรเจกต์", "One person counts for one role per decision in every project")} checked={o.lockRoles} disabled={save.isPending} onChange={(lockRoles) => save.mutate({ ...o, lockRoles })} />
        </Panel>
        <Panel><Head title={t("การเข้าใช้", "Sign-in")} />
          <div className="py-2"><Choose className="max-w-xs" label={t("ออกจากระบบเองเมื่อไม่ได้ใช้", "Sign out when not used for")} value={String(o.idleMinutes ?? 0)} options={IDLE.some(([v]) => v === String(o.idleMinutes ?? 0)) ? IDLE : [...IDLE, [String(o.idleMinutes), t(`${o.idleMinutes} นาที`, `${o.idleMinutes} minutes`)] as const]} onChange={(v) => save.mutate({ ...o, idleMinutes: Number(v) || null })} /></div>
          <Check label={t("ถามรหัสผ่านก่อนอนุมัติทุกครั้ง", "Ask for the password before every approval")} checked={o.confirmPassword} disabled={save.isPending} onChange={(confirmPassword) => save.mutate({ ...o, confirmPassword })} />
          <Check label={t("ทุกคนต้องยืนยันตัวตนสองชั้น", "Everyone must use two-step sign-in")} sub={t("คุณต้องเปิดของตัวเองในหน้าบัญชีของฉันก่อน", "Turn on your own in My account first")} checked={o.requireTotp} disabled={save.isPending} onChange={(requireTotp) => save.mutate({ ...o, requireTotp })} />
          <form key={o.allowedNetworks.join()} className="grid max-w-md gap-2 pt-2" onSubmit={(e) => { e.preventDefault(); save.mutate({ ...o, allowedNetworks: String(new FormData(e.currentTarget).get("networks")).split(/[\s,]+/).filter(Boolean) }); }}>
            <label htmlFor="networks">{t("เข้าได้เฉพาะจาก IP เหล่านี้ บรรทัดละหนึ่งรายการ เว้นว่างคือทุกที่", "Allow sign-in only from these IP addresses, one per line. Empty means anywhere")}</label>
            <Textarea id="networks" readOnly={ro} name="networks" rows={3} spellCheck={false} defaultValue={o.allowedNetworks.join("\n")} placeholder={"203.0.113.7\n10.0.0.0/8"} className="font-mono text-base" />
            <BigButton type="submit" variant="outline" className="justify-self-start" disabled={save.isPending}>{t("บันทึก IP", "Save addresses")}</BigButton>
          </form>
        </Panel>
        <Panel><Head title={t("บันทึกตรวจสอบ", "Audit log")} />
          <div className="py-2"><Choose className="max-w-xs" label={t("เก็บไว้นาน", "Keep for")} value={String(o.auditKeepDays ?? 0)} options={KEEP.some(([v]) => v === String(o.auditKeepDays ?? 0)) ? KEEP : [...KEEP, [String(o.auditKeepDays), t(`${o.auditKeepDays} วัน`, `${o.auditKeepDays} days`)]]} onChange={(v) => { if (v === "0" || confirm(t("รายการที่เก่ากว่านี้จะถูกลบถาวร ดาวน์โหลด CSV เก็บไว้ก่อนถ้าต้องใช้", "Older entries will be deleted for good. Download the CSV first if you need them"))) save.mutate({ ...o, auditKeepDays: Number(v) || null }); }} /></div>
        </Panel></>}
      {at === "approvers" && <><Roles /><Panel><Head title={t("ผู้อนุมัติที่ทุกโปรเจกต์ต้องมี", "Approvers every project must have")} sub={t("ตั้งเฉพาะขั้นที่อยากบังคับทุกโปรเจกต์ มีผลทันที ขั้นที่ไม่ตั้ง แต่ละโปรเจกต์กำหนดเอง", "Set only the stages you want to enforce everywhere. Takes effect at once. Projects decide the rest")} />
          <StageGroups extra={extra}>{(s, name) => { const r = o.rules.find((x) => x.stage === s); return <Line key={s} main={<Two top={name} sub={r ? sayRule(r.requirements) : t("ให้แต่ละโปรเจกต์กำหนดเอง", "Each project decides")} />}><TextButton aria-label={t(`ตั้งกฎกลางขั้น ${name}`, `Organisation rule for ${name}`)} onClick={() => setStage(s)}>{r ? t("แก้", "Edit") : t("ตั้งกฎ", "Set rule")}</TextButton></Line>; }}</StageGroups>
        </Panel>
        </>}
        {at === "advanced" && <><RuleSets /><DocTemplates />{!ro && <ApiTokens />}</>}
        <Dialog open={!!stage} onOpenChange={(x) => !x && setStage(null)}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          {stage && <RuleForm key={stage} stage={stage} name={extra.find((s) => s.slug === stage)?.name} groups={rule?.requirements ?? [[]]} busy={save.isPending} onSave={(requirements) => save.mutate({ ...o, rules: [...others, { stage, requirements }] })} onClear={rule && (() => save.mutate({ ...o, rules: others }))} />}
        </DialogContent></Dialog>
      </ReadOnly>;
    }}</Load>
  );
}
