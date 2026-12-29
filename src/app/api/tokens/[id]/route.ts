import { requireSystemAdmin, revokeApiToken } from "@/server/api-tokens";
import { handle } from "@/server/http";

export const DELETE = handle(async (_req, { params }: { params: Promise<{ id: string }> }) => {
  const actor = await requireSystemAdmin();
  return revokeApiToken(actor, (await params).id);
});
