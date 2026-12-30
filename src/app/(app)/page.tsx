"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Bar as Column, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Bar, DemoTag, Empty, Load, PageHead, Panel, Pill, ROW, TableBox, Two } from "@/components/bits";
import { FirstRun } from "@/components/first-run";
import { GateList } from "@/components/gate-list";
import { QuestionList } from "@/components/question-list";
import { useProject } from "@/components/shell";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { fmtDate, hours, waited } from "@/lib/format";
import { toAnswer } from "@/lib/questions";
import { stageName } from "@/lib/stages";
import { workLabel } from "@/lib/status";
import type { Overview, ProjectItem, QuestionItem } from "@/lib/types";
import { t } from "@/lib/i18n";

const config = { approve: { label: t("อนุมัติ", "Approved"), color: "var(--chart-1)" }, change: { label: t("ขอแก้ไข", "Changes requested"), color: "var(--chart-2)" } };

export default function Page() {
  const { project, keep } = useProject();
  const asked = useQuery({ queryKey: ["questions"], queryFn: () => api<QuestionItem[]>("/questions") });
  const q = useQuery({ queryKey: ["overview", project], queryFn: () => api<Overview>(`/overview${project ? `?project=${project}` : ""}`) });
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api<ProjectItem[]>("/projects") });
  if (projects.data && !projects.data.length) return <FirstRun />;
  return (
    <Load q={asked}>{(allAsked) => <Load q={q}>{(d) => {
      const mine = d.gates.filter((g) => g.mine), others = d.gates.filter((g) => !g.mine && !g.delivery).length;
      const asks = keep(allAsked).filter(toAnswer), waiting = mine.length + asks.length;
      const total = (k: "approve" | "change") => d.chart.reduce((n, x) => n + x[k], 0);
      const reviewed = total("approve") + total("change");
      return (
        <>
          <PageHead title={waiting ? t(`มี ${waiting} เรื่องรอคุณ`, `${waiting} waiting for you`) : t("ไม่มีเรื่องรอคุณ", "Nothing is waiting for you")} sub={others > 0 && <Link href="/inbox" className="text-muted-foreground underline underline-offset-3">{t("รอคนอื่นอีก", "Waiting for others:")}{" "}{others}{" "}{t("เรื่อง", "items")}</Link>} />
          {waiting > 0 && <div>
            {mine.length > 0 && <GateList items={mine.slice(0, 5)} />}
            {asks.length > 0 && <QuestionList items={asks.slice(0, 5)} />}
            {(mine.length > 5 || asks.length > 5) && <More href="/inbox">{t(`ดูทั้งหมด ${waiting} เรื่อง`, `See all ${waiting}`)}</More>}
          </div>}
          <Panel>
            <h2 className="mb-1 text-lg font-semibold">{t("งานที่ยังไม่เสร็จ", "Unfinished work")}</h2>
            {d.works.length ? <ul className="divide-y border-y">{d.works.slice(0, 8).map((w) => (
              <li key={w.id} className={ROW}>
                <Two top={<><Link href={`/works/${w.id}`} className="after:absolute after:inset-0">{w.label}</Link> {w.demo && <DemoTag />}</>} sub={w.stage ? t(`กำลังอยู่ขั้น ${stageName(w.stage)}`, `Now at ${stageName(w.stage)}`) : w.project} />
                <Bar done={w.completed} total={w.planned} />
                <div><Pill {...workLabel(w)} /></div>
              </li>
            ))}</ul> : <Empty title={t("ทุกงานเสร็จแล้ว", "All work is finished")} />}
            {d.works.length > 8 && <More href="/projects">{t(`ดูทั้งหมด ${d.works.length} งาน`, `See all ${d.works.length}`)}</More>}
          </Panel>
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
    }}</Load>}</Load>
  );
}
const More = (p: { href: string; children: React.ReactNode }) => <Link href={p.href} className="inline-flex min-h-11 items-center underline underline-offset-3">{p.children}</Link>;
const Swatch = ({ color }: { color: string }) => <span aria-hidden className="mr-1.5 inline-block size-2.5" style={{ background: color }} />;
