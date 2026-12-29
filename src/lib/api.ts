import { msg } from "@/lib/messages";
import { t } from "@/lib/i18n";

export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) { super(message); }
}
export async function api<T>(path: string, init?: { method: string; body?: unknown }): Promise<T> {
  const res = await fetch(`/api${path}`, init && { method: init.method, headers: { "content-type": "application/json" }, body: JSON.stringify(init.body ?? {}) });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith("/auth/")) window.location.assign("/login");
  if (!res.ok) throw new ApiError(res.status, msg(data.error ?? t("ติดต่อระบบไม่ได้", "Cannot reach the server")), data.code);
  return data as T;
}
export const post = <T = unknown>(path: string, body?: unknown) => api<T>(path, { method: "POST", body });
