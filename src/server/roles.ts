import "server-only";
import type { Sql } from "./db";

export interface DelegatedRole {
  role: string;
  delegatorId: string;
  delegatorName: string;
}

export interface RoleContext {
  own: string[];
  effective: string[];
  delegated: DelegatedRole[];
}

/** Own roles plus the roles of currently enabled, active delegators. */
export async function rolesFor(q: Sql, projectId: string, userId: string, ownerIds: string[] = [], ownerCanApprove = true): Promise<RoleContext> {
  const [member] = await q<{ roles: string[] }>("select roles from members where project_id=$1 and user_id=$2", [projectId, userId]);
  const own = member?.roles ?? [];
  const rows = await q<{ id: string; name: string; roles: string[] }>(`select u.id,u.name,m.roles
    from delegations d join users u on u.id=d.from_id join members m on m.project_id=d.project_id and m.user_id=d.from_id
    where d.project_id=$1 and d.to_id=$2 and d.ended_at is null and d.starts_at<=now() and d.ends_at>now()
      and u.disabled_at is null and d.from_id<>d.to_id`, [projectId, userId]);
  const delegated = rows.flatMap((r) => (ownerCanApprove || !ownerIds.includes(r.id))
    ? r.roles.map((role) => ({ role, delegatorId: r.id, delegatorName: r.name })) : []);
  return { own, delegated, effective: [...new Set([...own, ...delegated.map((x) => x.role)])] };
}

/** ใช้บทบาทที่รับมอบล้วน ๆ จึงถือว่าทำแทน ถ้ารับมอบจากหลายคนให้จดชื่อครบ */
export function usedDelegation(ctx: RoleContext, used: string[]) {
  if (used.some((role) => ctx.own.includes(role))) return null;
  const from = new Map(ctx.delegated.filter((x) => used.includes(x.role)).map((x) => [x.delegatorId, x.delegatorName]));
  return from.size ? { id: [...from.keys()][0], name: [...from.values()].join(", ") } : null;
}

/** projectId เป็น null คือจบทุกโปรเจกต์ ใช้ตอนปิดบัญชี */
export async function endDelegationsFor(q: Sql, userId: string, projectId: string | null) {
  await q("update delegations set ended_at=now() where ended_at is null and ends_at>now() and (from_id=$1 or to_id=$1) and ($2::text is null or project_id=$2)", [userId, projectId]);
}
