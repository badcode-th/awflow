import type { DocRef } from "@/lib/types";

export interface NamedDoc extends DocRef { title: string; unit: string | null }

/** Unit ของเอกสารในช่วงสร้าง อยู่ในที่อยู่แบบ construction/<unit>/<ขั้น>/ */
const unitOf = (d: DocRef) => { const p = d.path.split("/"), i = p.indexOf("construction"); return i >= 0 && d.stage && p[i + 2] === d.stage ? p[i + 1] : null; };

/** ชื่อที่คนอ่านแยกกันได้ ชื่อไฟล์ซ้ำกันทุก Unit จึงใช้หัวข้อในเอกสาร และบอก Unit เมื่อหัวข้อไม่ได้บอก */
export function nameDocs(docs: readonly DocRef[], titles: ReadonlyMap<string, string>, work: string): NamedDoc[] {
  return docs.map((d) => {
    const full = titles.get(d.path) ?? d.name.replace(/\.md$/, ""), end = `: ${work}`, title = full.length > end.length && full.endsWith(end) ? full.slice(0, -end.length) : full;
    const unit = unitOf(d);
    return { ...d, title, unit: unit && !title.includes(unit) ? unit : null };
  });
}
export const docHref = (work: string, path: string, hash?: string | null) => `/works/${work}?${new URLSearchParams({ doc: path })}${hash ? `#${encodeURIComponent(hash)}` : ""}`;
