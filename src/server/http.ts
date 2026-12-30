import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import net from "node:net";

export class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) {
    super(message);
  }
}

export const requestIp = new AsyncLocalStorage<string | null>();
export const requestContext = new AsyncLocalStorage<{ method: string; path: string; active: boolean }>();

const address = (value: string) => {
  let v = value.trim();
  if (v.startsWith("[")) {
    const end = v.indexOf("]");
    if (end < 0) return null;
    v = v.slice(1, end);
  } else if (net.isIP(v) === 0) {
    const port = v.match(/^(.*):(\d+)$/);
    if (port && net.isIP(port[1]) !== 0) v = port[1];
  }
  if (v.startsWith("::ffff:")) v = v.slice(7);
  return net.isIP(v) === 0 ? null : v;
};

export function forwardedIp(req: Request) {
  return forwardedIpFromHeaders(req.headers);
}

export function forwardedIpFromHeaders(headers: Pick<Headers, "get">) {
  const trusted = Number(process.env.AWFLOW_TRUST_PROXY ?? 0);
  if (!Number.isInteger(trusted) || trusted <= 0) return null;
  const addresses = headers.get("x-forwarded-for")?.split(",") ?? [];
  const selected = addresses[addresses.length - trusted];
  return selected === undefined ? null : address(selected);
}

/** ครอบ route handler: แปลง error เป็น JSON และกันคำขอเขียนข้ามเว็บ */
export function handle<C>(fn: (req: Request, ctx: C) => Promise<unknown>) {
  return (req: Request, ctx: C) => requestIp.run(forwardedIp(req), () => requestContext.run({ method: req.method, path: new URL(req.url).pathname, active: req.headers.get("x-awflow-active") === "1" }, async () => {
    try {
      const origin = req.headers.get("origin");
      if (req.method !== "GET" && origin && new URL(origin).host !== req.headers.get("host")) {
        throw new HttpError(403, "คำขอมาจากเว็บอื่น");
      }
      const result = await fn(req, ctx);
      // Queue mail only after the mutation has committed and the response is ready.
      const { scheduleMailSend } = await import("./mail");
      scheduleMailSend();
      if (result instanceof Response) return result;
      return Response.json(result ?? { ok: true });
    } catch (e) {
      if (e instanceof HttpError) return Response.json({ error: e.message, code: e.code }, { status: e.status });
      console.error(e);
      return Response.json({ error: "ระบบขัดข้อง รีเฟรชหน้าเพื่อดูว่าบันทึกแล้วหรือยัง ถ้ายังให้ลองใหม่ ถ้ายังไม่ได้ให้แจ้งผู้ดูแลระบบ" }, { status: 500 });
    }
  }));
}

const MB = 1024 * 1024;
/** ตัวเชื่อมส่งเอกสารและภาพมาเป็นก้อน คำขออื่นเล็กกว่านี้มาก */
export const SYNC_BODY = 64 * MB;

/** อ่านเท่าที่จำกัดไว้ เพราะหน้าเข้าสู่ระบบรับคำขอจากคนที่ยังไม่รู้ว่าเป็นใคร */
export async function body<T>(req: Request, max = MB): Promise<T> {
  if (!req.headers.get("content-type")?.startsWith("application/json")) throw new HttpError(415, "ต้องส่งเป็น JSON");
  if (Number(req.headers.get("content-length") ?? 0) > max) throw new HttpError(413, "ข้อมูลที่ส่งมาใหญ่เกินไป");
  const parts: Uint8Array[] = [], reader = req.body?.getReader();
  for (let size = 0; reader;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((size += value.byteLength) > max) { void reader.cancel().catch(() => {}); throw new HttpError(413, "ข้อมูลที่ส่งมาใหญ่เกินไป"); }
    parts.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString("utf8")) as T;
  } catch {
    throw new HttpError(400, "อ่านข้อมูลที่ส่งมาไม่ได้");
  }
}
export function text(v: unknown, label: string, max = 200): string {
  if (typeof v !== "string" || !v.trim()) throw new HttpError(400, `กรอก${label}ก่อน`);
  if (v.length > max) throw new HttpError(400, `${label}ยาวเกิน ${max} ตัวอักษร`);
  return v.trim();
}
