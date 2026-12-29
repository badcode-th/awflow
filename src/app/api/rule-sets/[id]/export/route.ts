import { requireUser } from "@/server/auth";
import { handle } from "@/server/http";
import { getRuleSet } from "@/server/rule-sets";

export const GET = handle(async (_req, { params }: { params: Promise<{ id: string }> }) => {
  await requireUser();
  const ruleSet = await getRuleSet((await params).id);
  return new Response(JSON.stringify({ format: "awflow-rules", version: 1, name: ruleSet.name, rules: ruleSet.rules }), {
    headers: { "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="${ruleSet.name.replace(/[^A-Za-z0-9._-]+/g, "-")}.json"` },
  });
});
