import { outdated } from "@/server/connector-build";
import type { MyMachines, HeldItem } from "@/lib/types";
import { requireUser } from "@/server/auth";
import { sql } from "@/server/db";
import { handle } from "@/server/http";

const iso = (v: Date | null) => v?.toISOString() ?? null;
export const GET = handle(async (): Promise<MyMachines> => {
  const u = await requireUser();
  const machines = await sql<{ id: string; name: string; project: string; accepts: "all" | "choices" | "ask"; connector_build: string | null; last_seen_at: Date | null; online: boolean }>(`select m.id,m.name,p.name as project,m.accepts,m.connector_build,m.last_seen_at,
    coalesce(m.last_seen_at>now()-interval '60 seconds' and m.revoked_at is null,false) as online
    from machines m join projects p on p.id=m.project_id where m.owner_id=$1 and m.revoked_at is null order by p.name,m.name`, [u.id]);
  const held = await sql<{ id: string; type: "delivery" | "answer"; from: string; message: string; work: string; project: string; machine: string; at: Date; href: string }>(`select d.id,'delivery' as type,de.user_name as from,d.message,w.data->>'label' as work,p.name as project,m.name as machine,d.created_at as at,
      '/gates/'||g.id as href from deliveries d join decisions de on de.id=d.decision_id join gates g on g.id=d.gate_id join works w on w.id=g.work_id join projects p on p.id=w.project_id join machines m on m.id=w.session_machine_id
      where d.status='held' and m.owner_id=$1
    union all select a.id,'answer' as type,a.user_name as from,a.message,w.data->>'label' as work,p.name as project,m.name as machine,a.created_at as at,
      '/questions/'||q.id as href from answers a join questions q on q.id=a.question_id join works w on w.id=q.work_id join projects p on p.id=w.project_id join machines m on m.id=w.session_machine_id
      where a.status='held' and m.owner_id=$1 order by at`, [u.id]);
  return { machines: machines.map((m) => ({ id: m.id, name: m.name, project: m.project, online: m.online, lastSeenAt: iso(m.last_seen_at), accepts: m.accepts, outdated: outdated(m) })), held: held.map((h) => ({ ...h, at: h.at.toISOString() })) as HeldItem[] };
});
