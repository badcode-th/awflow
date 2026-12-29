import "server-only";
import type { AccountDetail, AccountItem } from "@/lib/types";
import { sql, type Sql } from "./db";
import { pendingDeliveryCount } from "./access";

const iso = (v: Date | string | null | undefined) => v ? new Date(v).toISOString() : null;

export async function accountItems(q: Sql = sql): Promise<AccountItem[]> {
  const users = await q<{ id: string; name: string; username: string; is_admin: boolean; disabled_at: Date | null; last_seen_at: Date | null; created_at: Date }>("select id,name,username,is_admin,disabled_at,last_seen_at,created_at from users order by disabled_at is null desc,name");
  const memberships = await q<{ user_id: string; id: string; name: string; is_admin: boolean; roles: string[] }>(`select m.user_id,p.id,p.name,m.is_admin,m.roles from members m join projects p on p.id=m.project_id order by p.name`);
  return users.map((u) => ({ id: u.id, name: u.name, username: u.username, isAdmin: u.is_admin, disabledAt: iso(u.disabled_at), lastSeenAt: iso(u.last_seen_at), createdAt: iso(u.created_at)!, projects: memberships.filter((m) => m.user_id === u.id).map((m) => ({ id: m.id, name: m.name, isAdmin: m.is_admin, roles: m.roles })) }));
}

export async function accountDetail(id: string, q: Sql = sql): Promise<AccountDetail | null> {
  const [item] = (await accountItems(q)).filter((u) => u.id === id);
  if (!item) return null;
  const sessions = await q<{ n: number }>("select count(*)::int as n from sessions where user_id=$1 and expires_at>now()", [id]);
  const machines = await q<{ id: string; name: string; project: string; online: boolean }>(`select m.id,m.name,p.name as project,
      coalesce(m.last_seen_at > now() - interval '60 seconds' and m.revoked_at is null,false) as online
    from machines m join projects p on p.id=m.project_id where m.owner_id=$1 and m.revoked_at is null order by p.name,m.name`, [id]);
  const waiting = await pendingDeliveryCount(q, id, null);
  const soleAdminOf = item.disabledAt ? [] : await q<{ id: string; name: string }>(`select p.id,p.name from projects p join members mine on mine.project_id=p.id and mine.user_id=$1 and mine.is_admin
    where exists (select 1 from users u join members m on m.user_id=u.id and m.project_id=p.id and m.is_admin where u.disabled_at is null)
      and (select count(*) from users u join members m on m.user_id=u.id and m.project_id=p.id and m.is_admin where u.disabled_at is null)=1`, [id]);
  return { ...item, sessions: sessions[0]?.n ?? 0, machines, waiting, soleAdminOf };
}
