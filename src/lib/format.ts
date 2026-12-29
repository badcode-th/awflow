import { lang } from "./i18n";
import { t } from "@/lib/i18n";
const TZ = "Asia/Bangkok";
const LOCALE = lang() === "th" ? "th-TH-u-ca-gregory-nu-latn" : "en-GB";
const time = new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const date = new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, day: "numeric", month: "short" });
const dateYear = new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, day: "numeric", month: "short", year: "numeric" });
const dayKey = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
const year = (d: Date) => dayKey(d).slice(0, 4);

export function fmtDay(iso: string) {
  const d = new Date(iso), now = new Date();
  if (dayKey(d) === dayKey(now)) return t("วันนี้", "Today");
  if (dayKey(d) === dayKey(new Date(now.getTime() - 864e5))) return t("เมื่อวาน", "Yesterday");
  return year(d) === year(now) ? date.format(d) : dateYear.format(d);
}
export const fmtTime = (iso: string) => time.format(new Date(iso));
export const fmtDate = (iso: string) => date.format(new Date(iso));
export const fmtDateYear = (iso: string) => dateYear.format(new Date(iso));
export const fmtAt = (iso: string | null) => (iso ? `${fmtDay(iso)} ${fmtTime(iso)}` : t("ยังไม่มี", "None"));
export const sameDay = (a: string, b: string) => dayKey(new Date(a)) === dayKey(new Date(b));

export function waited(iso: string) {
  const min = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  if (min < 1) return t("เมื่อสักครู่", "just now");
  if (min < 60) return t(`${min} นาที`, `${min} min`);
  if (min < 48 * 60) return t(`${Math.floor(min / 60)} ชม.`, `${Math.floor(min / 60)} h`);
  return t(`${Math.floor(min / 1440)} วัน`, `${Math.floor(min / 1440)} days`);
}

/** เวลาเริ่มวันตามเวลาไทย เลื่อนไปกี่วันจากวันนี้ */
export const bangkokDay = (shift = 0) => new Date(new Date(`${dayKey(new Date())}T00:00:00+07:00`).getTime() + shift * 864e5).toISOString();

/** ระยะเวลาจากจำนวนชั่วโมง */
export const hours = (h: number) => (h < 1 ? t(`${Math.max(1, Math.round(h * 60))} นาที`, `${Math.max(1, Math.round(h * 60))} min`) : h < 48 ? t(`${Math.round(h * 10) / 10} ชม.`, `${Math.round(h * 10) / 10} h`) : t(`${Math.round(h / 24)} วัน`, `${Math.round(h / 24)} days`));
