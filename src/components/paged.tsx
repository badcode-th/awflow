"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "cn";
import { Find } from "@/components/pick";
import { pageFrom, pageNumbers, pagesOf } from "@/lib/pages";
import { t } from "@/lib/i18n";

type Patch = Record<string, string | number | null>;
/** ตัวกรอง แท็บ และเลขหน้าอยู่ในที่อยู่เว็บ กดย้อนกลับหรือส่งลิงก์ให้คนอื่นจึงได้หน้าเดิม ค่า null คือเอาออก */
export function useUrl() {
  const url = useSearchParams(), path = usePathname();
  const set = (patch: Patch) => {
    const next = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(patch)) if (v === null || v === "" || (k === "page" && v === 1)) next.delete(k); else next.set(k, String(v));
    window.history.replaceState(null, "", `${path}${next.size ? `?${next}` : ""}`);
  };
  return [url, set] as const;
}

export function Pager({ page, size, total, onPage }: { page: number; size: number; total: number; onPage: (n: number) => void }) {
  const nav = useRef<HTMLElement>(null), pages = pagesOf(total, size), at = Math.min(page, pages);
  if (total <= size) return null;
  const go = (n: number) => {
    onPage(n);
    // ปุ่มอยู่ท้ายรายการ หน้าใหม่ต้องเริ่มอ่านจากบนสุด
    const list = nav.current?.closest("[data-paged]");
    if (list && list.getBoundingClientRect().top < 0) list.scrollIntoView({ block: "start" });
  };
  const button = "grid h-11 min-w-11 place-items-center rounded-md px-2 tabular-nums outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40 md:h-9 md:min-w-9";
  return (
    <nav ref={nav} aria-label={t("เลือกหน้า", "Pages")} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 pt-3">
      <p aria-live="polite" className="text-[15px] text-muted-foreground tabular-nums">{t(`${((at - 1) * size + 1).toLocaleString()} ถึง ${Math.min(at * size, total).toLocaleString()} จาก ${total.toLocaleString()}`, `${((at - 1) * size + 1).toLocaleString()} to ${Math.min(at * size, total).toLocaleString()} of ${total.toLocaleString()}`)}</p>
      <div className="flex items-center">
        <button type="button" className={button} disabled={at <= 1} aria-label={t("หน้าก่อน", "Previous page")} onClick={() => go(at - 1)}><ChevronLeft className="size-5" /></button>
        <span className="px-2 tabular-nums sm:hidden">{at} / {pages}</span>
        {pageNumbers(at, pages).map((n, i) => n === null ? <span key={`gap${i}`} aria-hidden className="px-1 text-muted-foreground max-sm:hidden">…</span>
          : <button key={n} type="button" aria-label={t(`หน้า ${n}`, `Page ${n}`)} aria-current={n === at ? "page" : undefined} className={cn(button, "max-sm:hidden", n === at ? "bg-secondary font-medium" : "text-muted-foreground")} onClick={() => go(n)}>{n}</button>)}
        <button type="button" className={button} disabled={at >= pages} aria-label={t("หน้าถัดไป", "Next page")} onClick={() => go(at + 1)}><ChevronRight className="size-5" /></button>
      </div>
    </nav>
  );
}

/** แบ่งรายการที่โหลดมาครบแล้วเป็นหน้า ใส่ key เป็นคำค้นเพื่อกลับหน้าแรกเมื่อกรองใหม่ หรือใส่ param เพื่อเก็บเลขหน้าไว้ในที่อยู่เว็บ */
export function Paged<T>({ items, size = 20, param, children }: { items: readonly T[]; size?: number; param?: string; children: (shown: T[]) => React.ReactNode }) {
  const [url, setUrl] = useUrl(), [local, setLocal] = useState(1);
  const page = Math.min(param ? pageFrom(url.get(param)) : local, pagesOf(items.length, size));
  return <div data-paged className="min-w-0 scroll-mt-4">{children(items.slice((page - 1) * size, page * size))}<Pager page={page} size={size} total={items.length} onPage={(n) => (param ? setUrl({ [param]: n === 1 ? null : n }) : setLocal(n))} /></div>;
}

/** ช่องค้นหาที่เก็บคำไว้ในที่อยู่เว็บ รอให้หยุดพิมพ์ก่อนจึงค้น */
export function UrlFind({ label }: { label: string }) {
  const [url, setUrl] = useUrl(), [text, setText] = useState(url.get("q") ?? "");
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(wait.current), []);
  return <Find value={text} label={label} onChange={(v) => { setText(v); clearTimeout(wait.current); wait.current = setTimeout(() => setUrl({ q: v.trim(), page: null }), 250); }} />;
}

/** แบ่งหน้าที่ยาวเป็นส่วน ส่วนที่เปิดอยู่เก็บในที่อยู่เว็บ */
export function useTab<K extends string>(keys: readonly K[]) {
  const [url, setUrl] = useUrl(), at = url.get("tab");
  return [keys.find((k) => k === at) ?? keys[0], (k: K) => setUrl({ tab: k === keys[0] ? null : k, page: null, q: null })] as const;
}
export function Tabs<K extends string>({ label, tabs, value, onChange }: { label: string; tabs: readonly (readonly [K, string, number?])[]; value: K; onChange: (k: K) => void }) {
  return (
    <div role="tablist" aria-label={label} className="flex overflow-x-auto border-b">
      {tabs.map(([k, name, count]) => <button key={k} role="tab" type="button" aria-selected={value === k} onClick={() => onChange(k)} className={cn("-mb-px mr-5 min-h-11 border-b-2 border-transparent whitespace-nowrap text-muted-foreground outline-none hover:text-foreground focus-visible:text-foreground focus-visible:underline", value === k && "border-foreground font-medium text-foreground")}>{name}{count !== undefined && <span className="ml-1.5 tabular-nums">{count.toLocaleString()}</span>}</button>)}
    </div>
  );
}
