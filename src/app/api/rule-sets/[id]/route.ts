import { deleteRuleSet, getRuleSet, updateRuleSet } from "@/server/rule-sets";
import { requireSystemAdmin } from "@/server/api-tokens";
import { requireUser } from "@/server/auth";
import { body, handle } from "@/server/http";

type Ctx = { params: Promise<{ id: string }> };
export const GET = handle(async (_req, { params }: Ctx) => { await requireUser(); return getRuleSet((await params).id); });
export const PATCH = handle(async (req, { params }: Ctx) => { const actor = await requireSystemAdmin(); return updateRuleSet(actor, (await params).id, await body<Record<string, unknown>>(req)); });
export const DELETE = handle(async (_req, { params }: Ctx) => { const actor = await requireSystemAdmin(); return deleteRuleSet(actor, (await params).id); });
