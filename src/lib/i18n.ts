/** ภาษาของหน้าจอ ฝั่งเบราว์เซอร์ดูจาก <html lang> ที่เซิร์ฟเวอร์เลือกให้ การเปลี่ยนภาษาคือโหลดหน้าใหม่ */
export type Lang = "en" | "th";
export const LANG_COOKIE = "awflow_lang";

/** ผู้ใช้เลือกไว้ แล้วจึงค่าของเครื่องที่ติดตั้ง แล้วจึงภาษาของเบราว์เซอร์ */
export function pickLang(chosen: string | null | undefined, install: string | undefined, accept: string | null | undefined): Lang {
  for (const x of [chosen, install]) if (x === "th" || x === "en") return x;
  return accept?.trim().toLowerCase().startsWith("th") ? "th" : "en";
}

/** ฝั่งเซิร์ฟเวอร์ใช้ภาษาของเครื่องที่ติดตั้ง มีผลกับ webhook และบรรทัดอ้างอิงที่ส่งให้ agent */
export const lang = (): Lang => ((typeof document === "undefined" ? process.env.AWFLOW_LANG : document.documentElement.lang) === "th" ? "th" : "en");
export function switchLang() {
  document.cookie = `${LANG_COOKIE}=${lang() === "th" ? "en" : "th"}; path=/; max-age=31536000; samesite=lax`;
  window.location.reload();
}
export const t = <T,>(th: T, en: T): T => (lang() === "th" ? th : en);
