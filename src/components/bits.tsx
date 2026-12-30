"use client";
import { createContext, useContext } from "react";
import Link from "next/link";
import { cn } from "cn";
import { Button, buttonVariants } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import type { Label, Tone } from "@/lib/status";
import { t } from "@/lib/i18n";

// พื้นสีมีเฉพาะสิ่งที่ต้องลงมือทำ นอกนั้นเป็นตัวหนังสือธรรมดา
const TONES: Record<Tone, string> = {
  ok: "text-ok", wait: "rounded-sm bg-wait-bg px-1.5 text-wait", info: "text-info", bad: "rounded-sm bg-bad-bg px-1.5 text-bad", plain: "text-muted-foreground",
};
export function Pill({ text, tone }: Label) {
  return <span className={cn("inline-block font-medium", TONES[tone])}>{text}</span>;
}
export const DemoTag = () => <span className="text-sm font-normal text-muted-foreground">{t("(ตัวอย่าง)", "(sample)")}</span>;

/** หน้าดูอย่างเดียว (ผู้ตรวจสอบ) ปุ่มที่แก้ข้อมูลหายไป ช่องเลือกกดไม่ได้ */
const ViewOnly = createContext(false);
export function ReadOnly({ on, note, children }: { on: boolean; note?: string; children: React.ReactNode }) {
  return <ViewOnly.Provider value={on}>{on && <p className="rounded-sm bg-muted px-4 py-2 text-muted-foreground">{note ?? t("บัญชีผู้ตรวจสอบ ดูได้อย่างเดียว", "Auditor account, view only")}</p>}{children}</ViewOnly.Provider>;
}
export const useReadOnly = () => useContext(ViewOnly);

export function LinkButton({ variant = "default", className, ...p }: React.ComponentProps<typeof Link> & { variant?: "default" | "outline" }) {
  const ro = useReadOnly();
  if (ro) return null;
  return <Link {...p} className={cn(buttonVariants({ variant }), "h-11 px-4 text-base md:h-10", className as string)} />;
}
export function BigButton({ className, ...p }: React.ComponentProps<typeof Button>) {
  const ro = useReadOnly();
  if (ro) return null;
  return <Button {...p} className={cn("h-11 px-4 text-base md:h-10", className as string)} />;
}
/** ข้อมูลประกอบ เว้นช่องแทนการคั่นด้วยเครื่องหมาย */
export function Meta({ children, className }: { children: React.ReactNode; className?: string }) {
  return <p className={cn("flex flex-wrap gap-x-5 text-muted-foreground", className)}>{children}</p>;
}
export function PageHead({ title, sub, action, back }: { title: React.ReactNode; sub?: React.ReactNode; action?: React.ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {back && <Link href={back.href} className="text-[15px] text-muted-foreground hover:underline">{back.label}</Link>}
        <h1 className="text-2xl leading-snug font-semibold">{title}</h1>
        {sub}
      </div>
      {action}
    </div>
  );
}
/** หัวข้อหนึ่งส่วนในหน้า ไม่มีกรอบ กรอบสงวนไว้ให้เอกสารและกล่องอนุมัติ */
export function Panel({ className, ...p }: React.ComponentProps<"section">) {
  return <section {...p} className={cn("min-w-0", className)} />;
}
export function TableBox({ children }: { children: React.ReactNode }) {
  return <div className="[&_td]:py-1.5 [&_td]:pr-6 [&_td]:pl-0 [&_td]:align-top [&_td]:text-base [&_td]:leading-snug md:[&_td]:text-[15px] [&_td]:whitespace-normal [&_th]:h-8 [&_th]:pr-6 [&_th]:pl-0 [&_th]:text-sm [&_th]:font-normal [&_th]:text-muted-foreground">{children}</div>;
}
/** หนึ่งแถวในรายการที่มีสามช่อง บนมือถือช่องแรกเต็มแถว อีกสองช่องอยู่บรรทัดเดียวกัน */
export const ROW = "relative grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-0.5 py-2 leading-snug hover:bg-muted [&>:first-child]:col-span-2 md:grid-cols-[2fr_1fr_1.2fr] md:py-1.5 md:text-[15px] md:[&>:first-child]:col-span-1";
export function Two({ top, sub }: { top: React.ReactNode; sub: React.ReactNode }) {
  return <div className="min-w-0 leading-snug"><div className="font-medium">{top}</div>{sub && <div className="text-sm leading-snug text-muted-foreground">{sub}</div>}</div>;
}
export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return <div className="max-w-prose py-2"><p className="font-medium">{title}</p>{children && <div className="text-muted-foreground">{children}</div>}</div>;
}
export function Bar({ done, total }: { done: number; total: number }) {
  return (
    <div className="flex items-center gap-3">
      <div aria-hidden className="h-1.5 w-28 bg-zinc-200"><div className="h-full bg-foreground" style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></div>
      <span className="whitespace-nowrap tabular-nums"><span className="sr-only">{t("ผ่าน", "Done")}{" "}</span>{done}/{total}<span className="sr-only">{" "}{t("ขั้น", "stages")}</span></span>
    </div>
  );
}
/** สถานะโหลดและผิดพลาดแบบเดียวกันทุกหน้า ข้อมูลเดิมยังแสดงอยู่ถ้ารีเฟรชพลาด */
export function Load<T>({ q, children }: { q: { data: T | undefined; error: Error | null; refetch: () => unknown }; children: (d: T) => React.ReactNode }) {
  if (q.data !== undefined) {
    return <>{q.error && <p role="alert" className="rounded-sm bg-bad-bg px-4 py-2 text-bad">{t("รีเฟรชไม่สำเร็จ กำลังแสดงข้อมูลเดิม", "Refresh failed. Showing earlier data")}</p>}{children(q.data)}</>;
  }
  if (q.error) return <Empty title={q.error.message}><BigButton variant="outline" className="mt-3" onClick={() => q.refetch()}>{t("ลองอีกครั้ง", "Try again")}</BigButton></Empty>;
  return <div className="space-y-6" aria-busy="true" aria-label={t("กำลังโหลด", "Loading")}><Skeleton className="h-9 w-64" /><Skeleton className="h-40 w-full" /></div>;
}

export function Head({ title, sub, action }: { title: string; sub?: string; action?: React.ReactNode }) {
  return <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-2"><div><h2 className="text-lg font-semibold">{title}</h2>{sub && <p className="text-muted-foreground">{sub}</p>}</div>{action}</div>;
}
export function Line({ main, children }: { main: React.ReactNode; children?: React.ReactNode }) {
  return <div className="flex flex-wrap items-center gap-4 border-b py-2"><div className="min-w-52 flex-1">{main}</div>{children}</div>;
}
export function Check({ label, sub, checked, disabled, onChange }: { label: string; sub?: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  const ro = useReadOnly();
  return <label className="flex min-h-11 items-start gap-2 py-2"><input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-foreground" checked={checked} disabled={disabled || ro} onChange={(e) => onChange(e.target.checked)} /><span>{label}{sub && <span className="block text-[15px] text-muted-foreground">{sub}</span>}</span></label>;
}
/** ตัวเลือกสั้นๆ พร้อมป้ายกำกับ options เรียงตามลำดับที่ให้มา */
export function Choose({ label, value, options, onChange, className }: { label: string; value: string; options: readonly (readonly [string, string])[]; onChange: (v: string) => void; className?: string }) {
  const ro = useReadOnly();
  return (
    <div className={cn("grid gap-1", className)}>
      <span aria-hidden className="text-[15px] text-muted-foreground">{label}</span>
      <Select disabled={ro} value={value} onValueChange={(v) => onChange(v as string)} items={Object.fromEntries(options)}>
        <SelectTrigger aria-label={label} className="h-11! w-full min-w-40 text-base md:h-10!"><SelectValue /></SelectTrigger>
        <SelectContent>{options.map(([v, t]) => <SelectItem key={v} value={v} className="min-h-10 text-base">{t}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
}
export const TextButton = ({ className, ...p }: React.ComponentProps<typeof Button>) => <BigButton variant="ghost" {...p} className={cn("px-3 underline underline-offset-3", className as string)} />;
