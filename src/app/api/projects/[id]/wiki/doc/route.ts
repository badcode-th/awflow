import { requireMember, requireUser } from "@/server/auth";
import { handle, HttpError } from "@/server/http";
import { wikiDoc } from "@/server/wiki";

export const GET = handle(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireUser(), id = (await params).id;
  await requireMember(id, u);
  const path = new URL(req.url).searchParams.get("path");
  if (!path) throw new HttpError(404, "ไม่พบเอกสารนี้");
  return wikiDoc(id, path);
});
