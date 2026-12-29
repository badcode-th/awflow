import { requireMember, requireUser } from "@/server/auth";
import { handle, HttpError } from "@/server/http";
import { wikiSearch } from "@/server/wiki";

export const GET = handle(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireUser(), id = (await params).id;
  await requireMember(id, u);
  const q = new URL(req.url).searchParams.get("q");
  if (q === null) throw new HttpError(400, "กรอกคำค้นก่อน");
  return wikiSearch(id, q);
});
