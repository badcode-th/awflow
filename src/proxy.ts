import { NextResponse, type NextRequest } from "next/server";

/** หน้าเว็บรันได้เฉพาะสคริปต์ของตัวเอง และเว็บอื่นเอาไปฝังในกรอบไม่ได้ */
export function proxy(req: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64"), dev = process.env.NODE_ENV === "development";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    // กราฟและตารางใช้ style ในตัว element ซึ่งใส่ nonce ไม่ได้
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src 'self'${dev ? " ws:" : ""}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
  const headers = new Headers(req.headers);
  headers.set("content-security-policy", csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("content-security-policy", csp);
  return res;
}

// ไม่แตะ /api เพราะ proxy จำกัดขนาดคำขอ และตัวเชื่อมส่งเอกสารก้อนใหญ่
export const config = { matcher: [{ source: "/((?!api/|_next/static|_next/image|.*\\.(?:svg|png|ico|mjs)$).*)", missing: [{ type: "header", key: "next-router-prefetch" }, { type: "header", key: "purpose", value: "prefetch" }] }] };
