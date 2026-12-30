"use client";
import { useQuery } from "@tanstack/react-query";
import { Bar as Column, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Panel, TableBox } from "@/components/bits";
import { useProject } from "@/components/shell";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { fmtDate, hours, waited } from "@/lib/format";
import { t } from "@/lib/i18n";
import type { Overview } from "@/lib/types";

const config = { approve: { label: t("อนุมัติ", "Approved"), color: "var(--chart-1)" }, change: { label: t("ขอแก้ไข", "Changes requested"), color: "var(--chart-2)" } };

/** เวลารอของแต่ละบทบาทและจำนวนการตรวจ สำหรับผู้ดูแล */
export function ReviewStats() {
  const { project } = useProject();
  const q = useQuery({ queryKey: ["overview", project], queryFn: () => api<Overview>(`/overview${project ? `?project=${project}` : ""}`) });
  const d = q.data;
  if (!d) return null;
  const total = (k: "approve" | "change") => d.chart.reduce((n, x) => n + x[k], 0);
  const reviewed = total("approve") + total("change");
  return (
    <>
      {d.waiting.some((x) => x.open || x.done) && <Panel>
        <h2 className="mb-1 text-lg font-semibold">{t("รอแต่ละบทบาทนานแค่ไหน", "How long each role takes")}</h2>
        <TableBox><Table className="max-w-3xl"><TableHeader><TableRow><TableHead>{t("บทบาท", "Role")}</TableHead><TableHead>{t("รออยู่ตอนนี้", "Waiting now")}</TableHead><TableHead>{t("ปกติใช้เวลา ใน 30 วัน", "Usual time, last 30 days")}</TableHead></TableRow></TableHeader>
          <TableBody>{d.waiting.filter((x) => x.open || x.done).map((x) => <TableRow key={x.role}><TableCell className="font-medium">{x.role}</TableCell><TableCell>{x.open ? <>{x.open}{" "}{t("เรื่อง", "items")}{" "}<span className="text-muted-foreground">{t("นานสุด", "Longest")}{" "}{waited(x.oldest!)}</span></> : t("ไม่มี", "None")}</TableCell><TableCell>{x.medianHours === null ? t("ยังไม่มีข้อมูล", "No data yet") : hours(x.medianHours)}</TableCell></TableRow>)}</TableBody></Table></TableBox>
      </Panel>}
      {reviewed > 0 && <Panel>
        <h2 className="text-lg font-semibold">{t("การตรวจใน 14 วัน", "Reviews in 14 days")}</h2>
        <p className="mb-4 flex gap-x-5"><span><Swatch color="var(--chart-1)" />{t("อนุมัติ", "Approved")}{" "}{total("approve")}{t(" ครั้ง", "")}</span><span><Swatch color="var(--chart-2)" />{t("ขอแก้ไข", "Changes requested")}{" "}{total("change")}{t(" ครั้ง", "")}</span></p>
        <ChartContainer config={config} className="aspect-auto h-44 w-full max-w-3xl text-sm">
          <BarChart data={d.chart} margin={{ top: 8, left: 0, right: 0 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="day" tickFormatter={(v) => fmtDate(`${v}T12:00:00+07:00`)} tickLine={false} axisLine={false} minTickGap={28} tickMargin={8} />
            <YAxis allowDecimals={false} width={28} tickLine={false} axisLine={false} />
            <ChartTooltip content={<ChartTooltipContent labelFormatter={(v) => fmtDate(`${v}T12:00:00+07:00`)} />} />
            {(["approve", "change"] as const).map((k) => <Column key={k} dataKey={k} stackId="n" maxBarSize={28} fill={`var(--color-${k})`} stroke="var(--background)" isAnimationActive={false} />)}
          </BarChart>
        </ChartContainer>
      </Panel>}
    </>
  );
}
const Swatch = ({ color }: { color: string }) => <span aria-hidden className="mr-1.5 inline-block size-2.5" style={{ background: color }} />;
