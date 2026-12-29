import { requireMember, requireUser } from "@/server/auth";
import { sql } from "@/server/db";
import { handle, HttpError } from "@/server/http";

export const GET = handle(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireUser(), id = (await params).id;
  await requireMember(id, u);
  const filePath = new URL(req.url).searchParams.get("path");
  if (!filePath) throw new HttpError(404, "ไม่พบไฟล์นี้");
  const [file] = await sql<{ sha: string; type: string; bytes: Buffer }>("select sha,type,bytes from project_files where project_id=$1 and path=$2", [id, filePath]);
  if (!file) throw new HttpError(404, "ไม่พบไฟล์นี้");
  const headers = new Headers({
    "Content-Type": file.type,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cache-Control": "private",
    ETag: `"${file.sha}"`,
  });
  if (req.headers.get("if-none-match") === headers.get("ETag")) return new Response(null, { status: 304, headers });
  return new Response(file.bytes as unknown as BodyInit, { headers });
});
