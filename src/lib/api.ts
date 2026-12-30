import { msg } from "@/lib/messages";
import { t } from "@/lib/i18n";

export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) { super(message); }
}
// การรีเฟรชเบื้องหลังไม่นับว่ามีคนใช้ ระบบจึงให้เข้าใหม่ได้เมื่อทิ้งหน้าจอไว้
let touched = Date.now();
if (typeof window !== "undefined") for (const e of ["pointerdown", "keydown", "wheel", "touchmove"]) window.addEventListener(e, () => { touched = Date.now(); }, { passive: true });
const active = (): Record<string, string> => (Date.now() - touched < 60_000 ? { "x-awflow-active": "1" } : {});

export async function api<T>(path: string, init?: { method: string; body?: unknown }): Promise<T> {
  const offline = t("ติดต่อระบบไม่ได้ ตรวจการเชื่อมต่อ แล้วรีเฟรชดูว่าบันทึกแล้วหรือยัง", "Cannot reach the server. Check your connection, then refresh to see whether it was saved");
  const res = await fetch(`/api${path}`, init ? { method: init.method, headers: { "content-type": "application/json", ...active() }, body: JSON.stringify(init.body ?? {}) } : { headers: active() }).catch(() => { throw new ApiError(0, offline); });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith("/auth/")) window.location.assign("/login");
  if (!res.ok) throw new ApiError(res.status, msg(data.error ?? offline), data.code);
  return data as T;
}
export const post = <T = unknown>(path: string, body?: unknown) => api<T>(path, { method: "POST", body });
