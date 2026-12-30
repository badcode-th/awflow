import type { Person } from "@/lib/types";

/** หนึ่งรายการในช่องเลือก sub ช่วยแยกชื่อที่ซ้ำกัน และใช้ค้นหาได้ด้วย */
export interface Option { id: string; name: string; sub?: string }

const plain = (s: string) => s.normalize("NFC").toLowerCase();
/** พิมพ์หลายคำได้ สลับลำดับได้ ทุกคำต้องเจอ */
export const matches = (text: string, query: string) => { const s = plain(text); return plain(query).split(/\s+/).every((w) => s.includes(w)); };

/** จำนวนที่วาดต่อครั้ง รายการหลักพันจึงยังเปิดได้ทันที ที่เหลือให้พิมพ์ค้นหา */
export const SHOWN = 100;
/** รายการที่จะแสดง ถ้าตัวที่เลือกอยู่จะถูกตัดออกเพราะรายการยาว ให้ยกมาไว้บนสุด */
export function shortlist(options: readonly Option[], query: string, selected?: string | null): { items: Option[]; total: number } {
  const hits = query.trim() ? options.filter((o) => matches(`${o.name} ${o.sub ?? ""}`, query)) : [...options];
  const at = hits.findIndex((o) => o.id === selected);
  const items = at >= SHOWN ? [hits[at], ...hits.slice(0, SHOWN - 1)] : hits.slice(0, SHOWN);
  return { items, total: hits.length };
}
export const people = (xs: readonly Person[]): Option[] => xs.map((x) => ({ id: x.id, name: x.name, sub: x.username }));
