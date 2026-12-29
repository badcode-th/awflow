import { createApiToken, listApiTokens, requireSystemAdmin } from "@/server/api-tokens";
import { body, handle } from "@/server/http";

export const GET = handle(async () => { await requireSystemAdmin(); return listApiTokens(); });
export const POST = handle(async (req) => {
  const actor = await requireSystemAdmin();
  return createApiToken(actor, await body<Record<string, unknown>>(req));
});
