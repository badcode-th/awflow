import { createRuleSet, validateRuleSetRules } from "@/server/rule-sets";
import { requireSystemAdmin } from "@/server/api-tokens";
import { roleSettings } from "@/server/roles";
import { ruleStages } from "@/server/stages";
import { sql } from "@/server/db";
import { body, handle, HttpError } from "@/server/http";

export const POST = handle(async (req) => {
  const actor = await requireSystemAdmin(), input = await body<Record<string, unknown>>(req);
  if (input.format !== "awflow-rules" || input.version !== 1 || typeof input.name !== "string" || !Array.isArray(input.rules)) throw new HttpError(400, "ชุดกฎไม่ถูกต้อง");
  const settings = await roleSettings(sql);
  validateRuleSetRules(input.rules, new Set(settings.roles), await ruleStages(sql, null));
  return createRuleSet(actor, input.name, input.rules, "rule_set_imported");
});
