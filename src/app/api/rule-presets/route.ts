import { rulePresetDefinitions, presetIsForbidden } from "@/lib/rule-presets";
import { requireUser } from "@/server/auth";
import { sql } from "@/server/db";
import { handle } from "@/server/http";

export const GET = handle(async () => {
  await requireUser();
  const [settings] = await sql<{ lock_owner: boolean; lock_roles: boolean }>("select coalesce(lock_owner,false) as lock_owner,coalesce(lock_roles,false) as lock_roles from org_settings where id=true");
  const locks = { lockOwner: settings?.lock_owner ?? false, lockRoles: settings?.lock_roles ?? false };
  const presets = rulePresetDefinitions().map(({ id, name, description, recommended }) => ({ id, name, description, recommended, forbidden: presetIsForbidden(id, locks) }));
  return { presets, soloForbidden: locks.lockOwner };
});
