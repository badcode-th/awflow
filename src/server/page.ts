import "server-only";
import { HttpError } from "./http";

export interface PageQuery { limit: number; offset: number }
/** อ่าน page และ size จากที่อยู่ size สูงใช้ตอนดาวน์โหลด CSV */
export function pageQuery(search: URLSearchParams, size = 25, max = 1000): PageQuery {
  const read = (name: string, otherwise: number, top: number) => {
    const v = search.get(name), n = v === null ? otherwise : Number(v);
    if (!Number.isInteger(n) || n < 1 || n > top) throw new HttpError(400, "เลขหน้าไม่ถูกต้อง");
    return n;
  };
  const limit = read("size", size, max);
  return { limit, offset: (read("page", 1, 1_000_000) - 1) * limit };
}
const escapeLike = (v: string) => v.replace(/[\\%_]/g, "\\$&");
/** ทุกคำต้องเจอใน column (นิพจน์ SQL ที่เขียนเอง ไม่ใช่ค่าจากผู้ใช้) ต่อค่าเข้า params ให้ */
export function wordsLike(column: string, query: string | null, params: unknown[]): string[] {
  return (query ?? "").slice(0, 100).normalize("NFC").toLowerCase().split(/\s+/).filter(Boolean)
    .map((w) => { params.push(`%${escapeLike(w)}%`); return `lower(${column}) like $${params.length} escape '\\'`; });
}
export function isoDate(v: string | null) {
  if (v === null) return null;
  const d = new Date(v);
  if (!v || Number.isNaN(d.getTime())) throw new HttpError(400, "วันที่ไม่ถูกต้อง");
  return d.toISOString();
}
