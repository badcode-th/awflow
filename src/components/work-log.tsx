"use client";
import { msg } from "@/lib/messages";
import { useState } from "react";
import { toast } from "sonner";
import { cn } from "cn";
import { BigButton, Panel } from "@/components/bits";
import { Paged } from "@/components/paged";
import { eventSource, eventTitle, isProblem, isShown } from "@/lib/events";
import { fmtDay, fmtTime, sameDay } from "@/lib/format";
import type { WorkDetail } from "@/lib/types";
import { t } from "@/lib/i18n";

export function WorkLog({ w }: { w: WorkDetail }) {
  const [only, setOnly] = useState(false);
  const all = w.events.filter(isShown), bad = all.filter(isProblem), xs = only ? bad : all;
  const copy = async () => {
    const lines = xs.slice(0, 40).map((e) => `${e.at ?? "-"}  ${eventTitle(e)}  [${eventSource(e)}]${e.text ? `\n    ${msg(e.text)}` : ""}`);
    try { await navigator.clipboard.writeText([t(`งาน: ${w.label} (${w.project})`, `Work: ${w.label} (${w.project})`), t(`ขั้น: ${w.stage ?? "-"}`, `Stage: ${w.stage ?? "-"}`), ...w.issues.map((i) => t(`ปัญหา: ${i}`, `Problem: ${i}`)), "", ...lines].join("\n")); toast.success(t("คัดลอกแล้ว", "Copied")); }
    catch { toast.error(t("เบราว์เซอร์ไม่ให้คัดลอก", "The browser did not allow copying")); }
  };
  return (
    <Panel>
      <div className="mb-2 flex flex-wrap items-center gap-5">
        {([[false, t(`ทั้งหมด ${all.length}`, `All ${all.length}`)], [true, t(`เฉพาะปัญหา ${bad.length}`, `Problems ${bad.length}`)]] as const).map(([v, t]) => <button key={t} type="button" aria-pressed={only === v} onClick={() => setOnly(v)} className={cn("min-h-11 px-1 text-muted-foreground md:min-h-9", only === v && "font-medium text-foreground underline decoration-2 underline-offset-8")}>{t}</button>)}
        <BigButton variant="outline" className="ml-auto" onClick={copy}>{t("คัดลอกส่งให้ dev", "Copy for the developer")}</BigButton>
      </div>
      {w.issues.length > 0 && <ul className="mb-4 text-bad">{w.issues.map((i) => <li key={i}>{i}</li>)}</ul>}
      {!xs.length && <p className="py-6 text-center text-muted-foreground">{only ? t("ไม่พบปัญหา", "No problems found") : t("ยังไม่มีเหตุการณ์", "No events yet")}</p>}
      <Paged key={String(only)} items={xs} size={30}>{(rows) => <ol>{rows.map((e, i) => (
        <li key={`${e.source}${e.id}`}>
          {e.at && (i === 0 || !rows[i - 1].at || !sameDay(e.at, rows[i - 1].at!)) && <h3 className="mt-4 mb-1 font-semibold">{fmtDay(e.at)}</h3>}
          <div className="grid grid-cols-[3.5rem_1fr] gap-3 py-2"><time className="text-muted-foreground tabular-nums" dateTime={e.at ?? undefined}>{e.at ? fmtTime(e.at) : ""}</time>
            <div className="min-w-0"><p className={cn("font-medium", isProblem(e) && "text-bad")}>{eventTitle(e)}{e.source === "connector" && <span className="ml-2 text-sm font-normal text-muted-foreground">{eventSource(e)}</span>}</p>{e.text && <p className="line-clamp-4 wrap-anywhere whitespace-pre-line text-muted-foreground">{msg(e.text)}</p>}</div></div>
        </li>
      ))}</ol>}</Paged>
    </Panel>
  );
}
