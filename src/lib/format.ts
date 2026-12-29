const TZ = "Asia/Bangkok";
const LOCALE = "th-TH-u-ca-gregory-nu-latn";
const time = new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const date = new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, day: "numeric", month: "short" });
const dateYear = new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, day: "numeric", month: "short", year: "numeric" });
const dayKey = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
const year = (d: Date) => dayKey(d).slice(0, 4);

export function fmtDay(iso: string) {
  const d = new Date(iso), now = new Date();
  if (dayKey(d) === dayKey(now)) return "วันนี้";
  if (dayKey(d) === dayKey(new Date(now.getTime() - 864e5))) return "เมื่อวาน";
  return year(d) === year(now) ? date.format(d) : dateYear.format(d);
}
export const fmtTime = (iso: string) => time.format(new Date(iso));
export const fmtDate = (iso: string) => date.format(new Date(iso));
export const fmtDateYear = (iso: string) => dateYear.format(new Date(iso));
export const fmtAt = (iso: string | null) => (iso ? `${fmtDay(iso)} ${fmtTime(iso)}` : "ยังไม่มี");
export const sameDay = (a: string, b: string) => dayKey(new Date(a)) === dayKey(new Date(b));

export function waited(iso: string) {
  const min = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  if (min < 1) return "เมื่อสักครู่";
  if (min < 60) return `${min} นาที`;
  if (min < 48 * 60) return `${Math.floor(min / 60)} ชม.`;
  return `${Math.floor(min / 1440)} วัน`;
}

/** เวลาเริ่มวันตามเวลาไทย เลื่อนไปกี่วันจากวันนี้ */
export const bangkokDay = (shift = 0) => new Date(new Date(`${dayKey(new Date())}T00:00:00+07:00`).getTime() + shift * 864e5).toISOString();
