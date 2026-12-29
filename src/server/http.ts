import "server-only";

export class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) {
    super(message);
  }
}

/** ครอบ route handler: แปลง error เป็น JSON และกันคำขอเขียนข้ามเว็บ */
export function handle<C>(fn: (req: Request, ctx: C) => Promise<unknown>) {
  return async (req: Request, ctx: C) => {
    try {
      const origin = req.headers.get("origin");
      if (req.method !== "GET" && origin && new URL(origin).host !== req.headers.get("host")) {
        throw new HttpError(403, "คำขอมาจากเว็บอื่น");
      }
      return Response.json((await fn(req, ctx)) ?? { ok: true });
    } catch (e) {
      if (e instanceof HttpError) return Response.json({ error: e.message, code: e.code }, { status: e.status });
      console.error(e);
      return Response.json({ error: "ระบบขัดข้อง ลองใหม่อีกครั้ง" }, { status: 500 });
    }
  };
}

export async function body<T>(req: Request): Promise<T> {
  if (!req.headers.get("content-type")?.startsWith("application/json")) throw new HttpError(415, "ต้องส่งเป็น JSON");
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, "อ่านข้อมูลที่ส่งมาไม่ได้");
  }
}
export function text(v: unknown, label: string, max = 200): string {
  if (typeof v !== "string" || !v.trim()) throw new HttpError(400, `กรอก${label}ก่อน`);
  if (v.length > max) throw new HttpError(400, `${label}ยาวเกิน ${max} ตัวอักษร`);
  return v.trim();
}
