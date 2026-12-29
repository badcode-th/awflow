"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Bar as Column, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Bar, DemoTag, Empty, Load, PageHead, Panel, Pill, Two } from "@/components/bits";
import { FirstRun } from "@/components/first-run";
import { GateList } from "@/components/gate-list";
import { useProject } from "@/components/shell";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { api } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { stageName } from "@/lib/stages";
import { workLabel } from "@/lib/status";
import type { Overview, ProjectItem } from "@/lib/types";

const config = { approve: { label: "อนุมัติ", color: "var(--chart-1)" }, change: { label: "ขอแก้ไข", color: "var(--chart-2)" } };

export default function Page() {
  const { project } = useProject();
  const q = useQuery({ queryKey: ["overview", project], queryFn: () => api<Overview>(`/overview${project ? `?project=${project}` : ""}`) });
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api<ProjectItem[]>("/projects") });
  if (projects.data && !projects.data.length) return <FirstRun />;
  return (
    <Load q={q}>{(d) => {
      const mine = d.gates.filter((g) => g.mine), others = d.gates.filter((g) => !g.mine && !g.delivery).length;
      const total = (k: "approve" | "change") => d.chart.reduce((n, x) => n + x[k], 0);
      const reviewed = total("approve") + total("change");
      return (
        <>
          <PageHead title={mine.length ? `มี ${mine.length} เรื่องรอคุณอนุมัติ` : "ไม่มีเรื่องรอคุณ"} sub={others > 0 && <Link href="/inbox" className="text-muted-foreground underline underline-offset-3">รอคนอื่นอีก {others} เรื่อง</Link>} />
          {mine.length > 0 && <GateList items={mine} />}
          <Panel>
            <h2 className="mb-1 text-lg font-semibold">งานที่ยังไม่เสร็จ</h2>
            {d.works.length ? <ul className="divide-y border-y">{d.works.map((w) => (
              <li key={w.id} className="relative grid items-center gap-x-6 gap-y-1 py-3 hover:bg-muted md:grid-cols-[2fr_1fr_1.2fr]">
                <Two top={<><Link href={`/works/${w.id}`} className="after:absolute after:inset-0">{w.label}</Link> {w.demo && <DemoTag />}</>} sub={w.stage ? `กำลังอยู่ขั้น ${stageName(w.stage)}` : w.project} />
                <Bar done={w.completed} total={w.planned} />
                <div><Pill {...workLabel(w)} /></div>
              </li>
            ))}</ul> : <Empty title="ทุกงานเสร็จแล้ว" />}
          </Panel>
          {reviewed > 0 && <Panel>
            <h2 className="text-lg font-semibold">การตรวจใน 14 วัน</h2>
            <p className="mb-4 flex gap-x-5"><span><Swatch color="var(--chart-1)" />อนุมัติ {total("approve")} ครั้ง</span><span><Swatch color="var(--chart-2)" />ขอแก้ไข {total("change")} ครั้ง</span></p>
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
    }}</Load>
  );
}
const Swatch = ({ color }: { color: string }) => <span aria-hidden className="mr-1.5 inline-block size-2.5" style={{ background: color }} />;
