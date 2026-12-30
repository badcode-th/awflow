export const pagesOf = (total: number, size: number) => Math.max(1, Math.ceil(total / size));
/** เลขหน้าที่แสดง null คือช่วงที่ข้าม มีหน้าแรก หน้าสุดท้าย และหน้าข้างเคียงเสมอ */
export function pageNumbers(page: number, pages: number): (number | null)[] {
  const show = [...new Set([1, page - 1, page, page + 1, pages])].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  return show.flatMap((n, i) => { const gap = n - (show[i - 1] ?? 0); return gap === 2 ? [n - 1, n] : gap > 2 ? [null, n] : [n]; });
}
/** ค่า page จากที่อยู่เว็บ ค่าที่อ่านไม่ได้คือหน้าแรก */
export const pageFrom = (v: string | null) => (v && /^[1-9]\d{0,5}$/.test(v) ? Number(v) : 1);
