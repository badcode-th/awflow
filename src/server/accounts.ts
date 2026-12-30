import "server-only";
import type { AccountDetail, AccountItem, Paged, Person } from "@/lib/types";
import { sql, type Sql } from "./db";
import { pendingDeliveryCount } from "./access";

import { wordsLike, type PageQuery } from "./page";
const iso = (v: Date | string | null | undefined) => v ? new Date(v).toISOString() : null;

const PROJECTS_OF = "(select string_agg(p.name,' ') from members m join projects p on p.id=m.project_id where m.user_id=users.id)";
/** บัญชีทีละหน้า ค้นจากชื่อ ชื่อผู้ใช้ และชื่อโปรเจกต์ */
export async function accountPage(find: string | null, page: PageQuery): Promise<Paged<AccountItem>> {
  const params: unknown[] = [], where = wordsLike(`concat_ws(' ',name,username,${PROJECTS_OF})`, find, params), filter = where.length ? `where ${where.join(" and ")}` : "";
  const [count] = await sql<{ n: number }>(`select count(*)::int as n from users ${filter}`, params);
  return { total: count.n, items: await accountItems(sql, `${filter} order by disabled_at is null desc,name,id limit $${params.length + 1} offset $${params.length + 2}`, [...params, page.limit, page.offset]) };
}

async function accountItems(q: Sql, rest: string, params: unknown[]): Promise<AccountItem[]> {
  const users = await q<{ id: string; name: string; username: string; email: string | null; email_on: boolean; is_admin: boolean; is_auditor: boolean; expires_on: string | null; disabled_at: Date | null; last_seen_at: Date | null; created_at: Date }>(`select id,name,username,email,email_on,is_admin,is_auditor,expires_on::text as expires_on,disabled_at,last_seen_at,created_at from users ${rest}`, params);
  const memberships = await q<{ user_id: string; id: string; name: string; is_admin: boolean; roles: string[] }>(`select m.user_id,p.id,p.name,m.is_admin,m.roles from members m join projects p on p.id=m.project_id where m.user_id=any($1::text[]) order by p.name`, [users.map((u) => u.id)]);
  return users.map((u) => ({ id: u.id, name: u.name, username: u.username, email: u.email, emailOn: u.email_on, isAdmin: u.is_admin, isAuditor: u.is_auditor, expiresOn: u.expires_on, disabledAt: iso(u.disabled_at), lastSeenAt: iso(u.last_seen_at), createdAt: iso(u.created_at)!, projects: memberships.filter((m) => m.user_id === u.id).map((m) => ({ id: m.id, name: m.name, isAdmin: m.is_admin, roles: m.roles })) }));
}

export async function accountDetail(id: string, q: Sql = sql): Promise<AccountDetail | null> {
  const [item] = await accountItems(q, "where id=$1", [id]);
  if (!item) return null;
  const sessions = await q<{ n: number }>("select count(*)::int as n from sessions where user_id=$1 and expires_at>now()", [id]);
  const machines = await q<{ id: string; name: string; project: string; online: boolean }>(`select m.id,m.name,p.name as project,
      coalesce(m.last_seen_at > now() - interval '60 seconds' and m.revoked_at is null,false) as online
    from machines m join projects p on p.id=m.project_id where m.owner_id=$1 and m.revoked_at is null order by p.name,m.name`, [id]);
  const [two] = await q<{ on: boolean }>("select totp_enabled as on from users where id=$1", [id]);
  const waiting = await pendingDeliveryCount(q, id, null);
  const openWorks = await q<{ id: string; label: string; project: string; project_id: string; responsible: string | null; responsible_id: string | null; candidates: Person[] }>(`select w.id,w.data->>'label' as label,p.name as project,w.project_id,ru.name as responsible,w.responsible_id,
      coalesce((select jsonb_agg(jsonb_build_object('id',cu.id,'name',cu.name,'username',cu.username) order by cu.name) from members cm join users cu on cu.id=cm.user_id
        where cm.project_id=w.project_id and cu.disabled_at is null and not cu.is_auditor),'[]') as candidates
    from works w left join users ru on ru.id=w.responsible_id join projects p on p.id=w.project_id
    where coalesce(w.data->>'lifecycle','') not in ('complete','archived') and not p.demo and (w.responsible_id=$1 or exists (select 1 from users owner_user where owner_user.id=$1 and (
      owner_user.id=(select owner_machine.owner_id from machines owner_machine where owner_machine.id=w.session_machine_id)
      or lower(trim(owner_user.username))=lower(trim(w.data->>'owner'))
      or lower(trim(owner_user.name))=lower(trim(w.data->>'owner'))
    )))
    order by p.name,w.data->>'label'`, [id]);
  const soleAdminOf = item.disabledAt ? [] : await q<{ id: string; name: string }>(`select p.id,p.name from projects p join members mine on mine.project_id=p.id and mine.user_id=$1 and mine.is_admin
    where exists (select 1 from users u join members m on m.user_id=u.id and m.project_id=p.id and m.is_admin where u.disabled_at is null)
      and (select count(*) from users u join members m on m.user_id=u.id and m.project_id=p.id and m.is_admin where u.disabled_at is null)=1`, [id]);
  return { ...item, totp: Boolean(two?.on), sessions: sessions[0]?.n ?? 0, machines, waiting, soleAdminOf, openWorks: openWorks.map((w) => ({ id: w.id, label: w.label, project: w.project, projectId: w.project_id, responsible: w.responsible, responsibleId: w.responsible_id, candidates: w.candidates })) };
}
