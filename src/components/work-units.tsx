import { Commits, Uncommitted } from "@/components/commits";
import { Paged } from "@/components/paged";
import { stageName } from "@/lib/stages";
import type { WorkDetail } from "@/lib/types";
import { unitDone, unitStarted, waitsFor } from "@/lib/units";
import { t } from "@/lib/i18n";

const W = 208, H = 76, GX = 56, GY = 20;
type Unit = WorkDetail["units"][number];
const doneOf = (u: Unit) => u.stages.filter((s) => s.state === "done").length;
const say = (u: Unit) => !u.stages.length ? t("ยังไม่เริ่ม", "Not started") : unitDone(u) ? t("เสร็จแล้ว", "Finished") : unitStarted(u) ? t(`ทำอยู่ ${doneOf(u)} จาก ${u.stages.length} ขั้น`, `In progress, ${doneOf(u)} of ${u.stages.length} stages`) : t("ยังไม่เริ่ม", "Not started");

/** เริ่มหรือเสร็จแล้วบอกตามจริง ที่เหลือบอกว่าเริ่มได้หรือยังรอ Unit ไหนอยู่ */
const next = (u: Unit, all: Unit[]) => { if (unitDone(u) || unitStarted(u)) return say(u); const left = waitsFor(u, all).join(", "); return left ? t(`รอ ${left}`, `Waits for ${left}`) : t("เริ่มได้เลย", "Can start now"); };

/** วาง Unit เป็นคอลัมน์ตามลำดับที่ต้องรอกัน อันที่อยู่คอลัมน์เดียวกันทำพร้อมกันได้ */
export function layout(units: Unit[]) {
  const by = new Map(units.map((u) => [u.name, u])), memo = new Map<string, number>();
  const level = (name: string, seen: Set<string>): number => {
    if (memo.has(name)) return memo.get(name)!;
    if (seen.has(name)) return 0;
    const deps = by.get(name)!.dependsOn.filter((d) => by.has(d)), n = deps.length ? 1 + Math.max(...deps.map((d) => level(d, new Set(seen).add(name)))) : 0;
    memo.set(name, n); return n;
  };
  const rows: number[] = [];
  return units.map((u) => { const col = level(u.name, new Set()), row = (rows[col] = (rows[col] ?? -1) + 1); return { u, x: col * (W + GX), y: row * (H + GY) }; });
}

export function WorkUnits({ units }: { units: Unit[] }) {
  const at = layout(units), pos = new Map(at.map((p) => [p.u.name, p]));
  const width = Math.max(...at.map((p) => p.x)) + W, height = Math.max(...at.map((p) => p.y)) + H;
  return (
    <div className="grid gap-8">
      <p className="text-muted-foreground">{t("เส้นชี้จาก Unit ที่ต้องเสร็จก่อน ไปยัง Unit ที่รอ", "Arrows go from a Unit that must finish first to the Unit that waits for it")}</p>
      <div className="overflow-x-auto pb-2">
        <div className="relative" style={{ width: width + 4, height: height + 4 }}>
          <svg aria-hidden className="absolute inset-0 text-zinc-400" width={width + 4} height={height + 4}>
            <defs><marker id="tip" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0L8 4L0 8z" fill="currentColor" /></marker></defs>
            {at.flatMap((p) => p.u.dependsOn.flatMap((d) => { const from = pos.get(d); if (!from) return []; const x1 = from.x + W, y1 = from.y + H / 2, x2 = p.x - 2, y2 = p.y + H / 2, m = x1 + GX / 2; return <path key={`${d}>${p.u.name}`} d={`M${x1} ${y1}C${m} ${y1} ${m} ${y2} ${x2} ${y2}`} fill="none" stroke="currentColor" strokeWidth="1.5" markerEnd="url(#tip)" />; }))}
          </svg>
          {at.map(({ u, x, y }) => { const all = unitDone(u); return (
            <div key={u.name} className="absolute flex flex-col justify-center rounded-md border bg-background px-3" style={{ left: x, top: y, width: W, height: H }}>
              <p className="truncate font-medium" title={u.name}>{u.name}</p><p className={`text-[15px] ${all ? "text-ok" : "text-muted-foreground"}`}>{say(u)}</p>
            </div>); })}
        </div>
      </div>
      <Paged items={units} size={15}>{(rows) => <ul className="max-w-3xl divide-y border-y">{rows.map((u) => <li key={u.name} className="py-2.5"><p className="font-medium">{u.name}</p>
        <p className="text-[15px] text-muted-foreground">{next(u, units)}</p>
        {u.stages.length > 0 && <p className="flex flex-wrap gap-x-4 text-[15px]">{u.stages.map((s) => <span key={s.slug} className={s.state === "done" ? "text-ok" : s.state === "doing" ? "text-info" : "text-muted-foreground"}>{stageName(s.slug)} {s.state === "done" ? t("ผ่านแล้ว", "done") : s.state === "doing" ? t("กำลังทำ", "in progress") : t("ยังไม่ถึง", "not reached yet")}</span>)}</p>}
        {(u.commits.length > 0 || u.uncommitted.length > 0) && <div className="grid gap-1 pt-2"><Commits items={u.commits} /><Uncommitted files={u.uncommitted} /></div>}</li>)}</ul>}</Paged>
    </div>
  );
}
