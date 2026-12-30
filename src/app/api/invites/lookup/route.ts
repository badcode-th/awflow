import { body, handle } from "@/server/http";
import { inviteToken, lookupInvite } from "@/server/invites";
import { enforceNetwork } from "@/server/network";

export const POST = handle(async (req) => {
  await enforceNetwork();
  const b = await body<Record<string, unknown>>(req);
  return lookupInvite(inviteToken(b.token));
});
