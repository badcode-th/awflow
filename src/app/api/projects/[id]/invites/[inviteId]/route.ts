import { requireUser } from "@/server/auth";
import { revokeInvite } from "@/server/invites";
import { handle } from "@/server/http";

type Ctx = { params: Promise<{ id: string; inviteId: string }> };

export const DELETE = handle(async (_req, { params }: Ctx) => {
  const actor = await requireUser(), { id, inviteId } = await params;
  return revokeInvite(actor, id, inviteId);
});
