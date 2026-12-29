import { requireMember, requireUser } from "@/server/auth";
import { handle } from "@/server/http";
import { wikiGraph } from "@/server/wiki";

export const GET = handle(async (_req, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireUser(), id = (await params).id;
  await requireMember(id, u);
  return wikiGraph(id);
});
