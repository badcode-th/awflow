import { createRuleSet, listRuleSets } from "@/server/rule-sets";
import { requireSystemAdmin } from "@/server/api-tokens";
import { requireUser } from "@/server/auth";
import { body, handle } from "@/server/http";

export const GET = handle(async () => { await requireUser(); return listRuleSets(); });
export const POST = handle(async (req) => {
  const actor = await requireSystemAdmin();
  const input = await body<Record<string, unknown>>(req);
  return createRuleSet(actor, input.name, input.rules);
});
