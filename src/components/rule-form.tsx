"use client";
import { useState } from "react";
import { BigButton, Check } from "@/components/bits";
import { PickMany } from "@/components/pick";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { OrgRole } from "@/lib/types";
import { sayRule, stageName, type Requirement } from "@/lib/stages";
import { t } from "@/lib/i18n";

export function Checks({ value, onChange, legend }: { value: string[]; onChange: (v: string[]) => void; legend: string }) {
  const q = useQuery({ queryKey: ["roles"], queryFn: () => api<OrgRole[]>("/org/roles") });
  const roles = [...new Set([...(q.data ?? []).map((r) => r.name), ...value])];
  // ไม่กี่บทบาทเห็นครบในตาเดียวดีกว่า มากกว่านั้นค้นหาเร็วกว่า
  if (roles.length > 8) return <PickMany label={legend} placeholder={t("เลือกบทบาท", "Choose roles")} value={value} options={roles.map((r) => ({ id: r, name: r }))} onChange={onChange} />;
  return <fieldset><legend className="mb-1 font-medium">{legend}</legend><div className="flex flex-wrap gap-x-5">{roles.map((r) => <Check key={r} label={r} checked={value.includes(r)} onChange={(on) => onChange(on ? [...value, r] : value.filter((x) => x !== r))} />)}</div></fieldset>;
}
export function RuleForm({ stage, name, groups, busy, onSave, onClear }: { stage: string; name?: string; groups: Requirement[]; busy: boolean; onClear?: () => void; onSave: (g: Requirement[]) => void }) {
  const [gs, setGs] = useState(groups), full = gs.filter((g) => g.length);
  return <><DialogHeader><DialogTitle>{t("ผู้อนุมัติขั้น", "Approvers for")}{" "}{stageName(stage, name)}</DialogTitle><DialogDescription className="text-base">{t("เรื่องที่รออยู่และยังไม่มีใครกดจะใช้กฎใหม่ทันที", "Applies at once to items nobody has decided yet")}</DialogDescription></DialogHeader>
    {gs.map((g, i) => <Checks key={i} legend={gs.length > 1 ? t(`กลุ่มที่ ${i + 1} ต้องมีหนึ่งคนจาก`, `Group ${i + 1}, one person from`) : t("ใครอนุมัติได้ คนใดคนหนึ่งก็พอ", "Who can approve. Any one of them is enough")} value={g} onChange={(v) => setGs(gs.map((x, j) => (j === i ? v : x)))} />)}
    {gs.length < 3 && <BigButton variant="outline" onClick={() => setGs([...gs, []])}>{t("ต้องให้อีกฝ่ายผ่านด้วย", "Another group must approve too")}</BigButton>}
    {full.length > 0 && <p aria-live="polite">{t("ผ่านเมื่อ", "Passes when")} <span className="font-medium">{sayRule(full)}</span> {t("กด Approve", full.length === 1 && full[0].length === 1 ? "approves" : "approve")}</p>}
    <BigButton disabled={busy || !full.length} onClick={() => onSave(full)}>{t("บันทึก", "Save")}</BigButton>{onClear && <BigButton variant="outline" disabled={busy} onClick={onClear}>{t("เอาออกจากกฎกลาง", "Remove from organisation rules")}</BigButton>}</>;
}
