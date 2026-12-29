"use client";
import { useState } from "react";
import { BigButton, Check } from "@/components/bits";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ROLES, stageName, type Requirement } from "@/lib/stages";

export function Checks({ value, onChange, legend }: { value: string[]; onChange: (v: string[]) => void; legend: string }) {
  return <fieldset><legend className="mb-1 font-medium">{legend}</legend><div className="flex flex-wrap gap-x-5">{ROLES.map((r) => <Check key={r} label={r} checked={value.includes(r)} onChange={(on) => onChange(on ? [...value, r] : value.filter((x) => x !== r))} />)}</div></fieldset>;
}
export function RuleForm({ stage, groups, busy, onSave, onClear }: { stage: string; groups: Requirement[]; busy: boolean; onClear?: () => void; onSave: (g: Requirement[]) => void }) {
  const [gs, setGs] = useState(groups);
  return <><DialogHeader><DialogTitle>ผู้อนุมัติขั้น {stageName(stage)}</DialogTitle><DialogDescription className="text-base">เรื่องที่รออยู่และยังไม่มีใครกดจะใช้กฎใหม่ทันที</DialogDescription></DialogHeader>
    {gs.map((g, i) => <Checks key={i} legend={gs.length > 1 ? `กลุ่มที่ ${i + 1}` : "ใครอนุมัติได้"} value={g} onChange={(v) => setGs(gs.map((x, j) => (j === i ? v : x)))} />)}
    {gs.length < 3 && <BigButton variant="outline" onClick={() => setGs([...gs, []])}>เพิ่มกลุ่มที่ต้องผ่านด้วย</BigButton>}
    <BigButton disabled={busy || !gs.some((g) => g.length)} onClick={() => onSave(gs.filter((g) => g.length))}>บันทึก</BigButton>{onClear && <BigButton variant="outline" disabled={busy} onClick={onClear}>เอาออกจากกฎกลาง</BigButton>}</>;
}
