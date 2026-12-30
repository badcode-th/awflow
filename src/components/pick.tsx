"use client";
import { useId, useState } from "react";
import { Combobox } from "@base-ui/react/combobox";
import { CheckIcon, ChevronDownIcon, SearchIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import { Input } from "@/components/ui/input";
import { shortlist, type Option } from "@/lib/pick";
import { t } from "@/lib/i18n";

const same = (a: Option, b: Option) => a.id === b.id;
const nameOf = (o: Option) => o.name;
const TRIGGER = "flex h-11 w-full min-w-40 items-center justify-between gap-1.5 rounded-lg border border-input bg-transparent pr-2 pl-2.5 text-left text-base transition-colors outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 md:h-10";

/** ช่องค้นหาและรายการ ใช้ร่วมกันทั้งแบบเลือกหนึ่งและเลือกหลายรายการ */
function Popup({ label, shown, total }: { label: string; shown: number; total: number }) {
  return (
    <Combobox.Portal><Combobox.Positioner align="start" sideOffset={4} className="isolate z-50">
      <Combobox.Popup aria-label={label} className="flex max-h-[min(24rem,var(--available-height))] w-(--anchor-width) max-w-(--available-width) min-w-72 flex-col overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none">
        <div className="flex items-center gap-2 border-b px-3">
          <SearchIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <Combobox.Input placeholder={t("พิมพ์เพื่อค้นหา", "Type to search")} aria-label={t(`ค้นหา ${label}`, `Search ${label}`)} className="h-11 w-full min-w-0 bg-transparent text-base outline-none placeholder:text-muted-foreground" />
        </div>
        <Combobox.Empty className="px-3 py-3 text-muted-foreground empty:hidden">{t("ไม่พบรายการที่ค้นหา", "Nothing found")}</Combobox.Empty>
        <Combobox.List className="min-h-0 overflow-y-auto overscroll-contain p-1 data-empty:hidden">
          {(o: Option) => (
            <Combobox.Item key={o.id} value={o} className="relative flex min-h-11 cursor-default flex-col justify-center rounded-md py-1.5 pr-9 pl-2 text-base outline-none select-none data-highlighted:bg-accent md:min-h-10">
              <span className="wrap-anywhere">{o.name}</span>{o.sub && <span className="text-[15px] leading-snug wrap-anywhere text-muted-foreground">{o.sub}</span>}
              <Combobox.ItemIndicator className="absolute top-1/2 right-2.5 -translate-y-1/2"><CheckIcon className="size-4" /></Combobox.ItemIndicator>
            </Combobox.Item>
          )}
        </Combobox.List>
        <Combobox.Status className="border-t px-3 py-2 text-[15px] text-muted-foreground empty:hidden">{total > shown ? t(`แสดง ${shown} จาก ${total.toLocaleString()} รายการ พิมพ์เพื่อค้นหา`, `Showing ${shown} of ${total.toLocaleString()}. Type to search`) : null}</Combobox.Status>
      </Combobox.Popup>
    </Combobox.Positioner></Combobox.Portal>
  );
}

type Shared = { label: string; options: readonly Option[]; placeholder?: string; disabled?: boolean; className?: string };

/** เลือกหนึ่งรายการจากข้อมูลที่เพิ่มขึ้นได้ ส่วนตัวเลือกตายตัวไม่กี่ข้อใช้ Choose */
export function Pick({ label, value, options, onChange, placeholder = t("เลือก", "Choose"), disabled, className, bare }: Shared & { value: string | null; onChange: (id: string) => void;
  /** ไม่แสดงป้ายและกรอบ ใช้ในแถบบน */
  bare?: boolean }) {
  const id = useId(), [find, setFind] = useState("");
  const { items, total } = shortlist(options, find, value), chosen = options.find((o) => o.id === value) ?? null;
  return (
    <div className={cn("grid min-w-0 gap-1", className)}>
      <span id={`${id}l`} className={bare ? "sr-only" : "text-[15px] text-muted-foreground"}>{label}</span>
      <Combobox.Root items={options} filteredItems={items} value={chosen} onValueChange={(o) => { if (o) onChange(o.id); }} inputValue={find} onInputValueChange={setFind}
        isItemEqualToValue={same} itemToStringLabel={nameOf} autoHighlight disabled={disabled}>
        <Combobox.Trigger aria-labelledby={`${id}l ${id}v`} className={cn(TRIGGER, bare && "min-w-0 border-0 px-2 font-medium hover:bg-muted md:h-11")}>
          <span id={`${id}v`} className={cn("truncate", !chosen && "text-muted-foreground")}>{chosen?.name ?? placeholder}{!bare && chosen?.sub && <span className="ml-2 text-[15px] text-muted-foreground">{chosen.sub}</span>}</span><ChevronDownIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        </Combobox.Trigger>
        <Popup label={label} shown={items.length} total={total} />
      </Combobox.Root>
    </div>
  );
}

/** เลือกหลายรายการ รายการที่เลือกแล้วอยู่ใต้ช่อง เอาออกได้โดยไม่ต้องเปิดหา */
export function PickMany({ label, value, options, onChange, placeholder = t("เลือก", "Choose"), disabled, className }: Shared & { value: readonly string[]; onChange: (ids: string[]) => void }) {
  const id = useId(), [find, setFind] = useState("");
  // กดเลือกแล้วคำค้นต้องคงอยู่ ไม่อย่างนั้นรายการจะเลื่อนใต้นิ้วและกดผิดตัว
  const { items, total } = shortlist(options, find), chosen = options.filter((o) => value.includes(o.id));
  return (
    <div className={cn("grid min-w-0 gap-1", className)}>
      <span id={`${id}l`} className="text-[15px] text-muted-foreground">{label}</span>
      <Combobox.Root multiple items={options} filteredItems={items} value={chosen} onValueChange={(xs) => onChange(xs.map((o) => o.id))} inputValue={find} onInputValueChange={(v, e) => { if (!(e.reason === "input-clear" && e.isItemPress)) setFind(v); }}
        isItemEqualToValue={same} itemToStringLabel={nameOf} autoHighlight disabled={disabled}>
        <Combobox.Trigger aria-labelledby={`${id}l ${id}v`} className={TRIGGER}>
          <span id={`${id}v`} className={cn("truncate", !chosen.length && "text-muted-foreground")}>{chosen.length ? t(`เลือกแล้ว ${chosen.length}`, `${chosen.length} chosen`) : placeholder}</span><ChevronDownIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        </Combobox.Trigger>
        <Popup label={label} shown={items.length} total={total} />
      </Combobox.Root>
      {chosen.length > 0 && <ul className="flex max-h-40 flex-wrap gap-x-4 overflow-y-auto">{chosen.map((o) => <li key={o.id} className="flex min-w-0 items-center"><span className="wrap-anywhere">{o.name}</span>
        <button type="button" disabled={disabled} aria-label={t(`เอา ${o.name} ออก`, `Remove ${o.name}`)} onClick={() => onChange(value.filter((x) => x !== o.id))} className="grid size-11 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 md:size-9"><XIcon className="size-4" /></button></li>)}</ul>}
    </div>
  );
}

/** ช่องกรองรายการที่อยู่ในหน้าแล้ว */
export function Find({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return <Input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={t("ค้นหา", "Search")} aria-label={label} className="h-11 max-w-sm text-base md:h-10" />;
}
