"use client";
import { useState } from "react";
import { Commits, commitFor } from "@/components/commits";
import { Check, Pill, TableBox } from "@/components/bits";
import { Paged } from "@/components/paged";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { stageName } from "@/lib/stages";
import type { Label } from "@/lib/status";
import type { WorkDetail } from "@/lib/types";
import { t } from "@/lib/i18n";

const label = (s: string): Label => { const k = s.toUpperCase(); return k === "OK" ? { text: t("ทำแล้ว", "Done"), tone: "ok" } : k === "GAP" ? { text: t("ยังไม่มีที่รองรับ", "Not covered yet"), tone: "wait" } : k === "DEFERRED" ? { text: t("เลื่อนออกไป", "Deferred"), tone: "plain" } : k === "N/A" ? { text: t("ไม่เกี่ยวข้อง", "Does not apply"), tone: "plain" } : { text: s, tone: "plain" }; };
const gap = (r: WorkDetail["trace"][number]) => r.links.some((l) => l.status.toUpperCase() === "GAP");

/** ข้อกำหนดแต่ละข้อถูกนำไปทำที่ไหนบ้าง ตามที่ agent บันทึกไว้ */
export function WorkTrace({ rows: all, units }: { rows: WorkDetail["trace"]; units: WorkDetail["units"] }) {
  const [only, setOnly] = useState(false);
  const gaps = all.filter(gap).length, shown = only ? all.filter(gap) : all;
  return (
    <div>
      <p>{gaps ? t(`ยังไม่มีที่รองรับ ${gaps} จาก ${all.length} ข้อ`, `${gaps} of ${all.length} not covered yet`) : t(`มีที่รองรับครบทั้ง ${all.length} ข้อ`, `All ${all.length} are covered`)} <span className="text-muted-foreground">{t("ตามที่ agent บันทึกไว้", "as recorded by the agent")}</span></p>
      {gaps > 0 && <Check label={t("ดูเฉพาะข้อที่ยังไม่มีที่รองรับ", "Show only what is not covered")} checked={only} onChange={setOnly} />}
      <Paged key={String(only)} items={shown} size={25}>{(rows) => <TableBox><Table><TableHeader><TableRow><TableHead>{t("ข้อกำหนด", "Requirement")}</TableHead><TableHead>{t("นำไปทำที่", "Where it is done")}</TableHead></TableRow></TableHeader>
        <TableBody>{rows.map((r) => <TableRow key={r.id}><TableCell className="w-2/5"><span className="font-medium">{r.id}</span>{r.title && <span className="block">{r.title}</span>}</TableCell>
          <TableCell><ul className="grid gap-1">{r.links.map((l, i) => <li key={i}>{stageName(l.stage)}{l.unit && ` ${l.unit}`} <Pill {...label(l.status)} />{l.target && <span className="block text-[15px] wrap-anywhere text-muted-foreground">{l.target}</span>}<InGit {...commitFor(units, l.unit, l.target)} /></li>)}</ul></TableCell></TableRow>)}</TableBody></Table></TableBox>}</Paged>
    </div>
  );
}

const InGit = ({ commit, uncommitted }: Partial<NonNullable<ReturnType<typeof commitFor>>>) => <>{commit && <Commits items={[commit]} />}{uncommitted && <span className="block text-[15px] text-muted-foreground">{t("มีส่วนที่ยังไม่ได้ commit", "Has changes that are not committed")}</span>}</>;
