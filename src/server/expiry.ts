import "server-only";
import { audit } from "./audit";
import { revokeMachines, voidPending } from "./access";
import { sql, tx } from "./db";
import { endDelegationsFor } from "./roles";

const TODAY = "(now() at time zone 'Asia/Bangkok')::date";
const DUE = `disabled_at is null and expires_on < ${TODAY}`;

/** ปิดบัญชีที่หมดอายุ เรียกทุกคำขอ จึงล็อกเฉพาะตอนที่มีคนถึงกำหนดจริง */
export async function expireAccounts() {
  if (!(await sql(`select 1 from users where ${DUE} limit 1`)).length) return;
  await tx(async (q) => {
    await q("select pg_advisory_xact_lock($1)", [738424]);
    await q("select id from projects order by id for update");
    const due = await q<{ id: string; name: string }>(`select id,name from users where ${DUE} order by id for update`);
    for (const person of due) {
      const sessions = await q<{ token_hash: string }>("delete from sessions where user_id=$1 returning token_hash", [person.id]);
      await q("delete from known_devices where user_id=$1", [person.id]);
      const stopped = await voidPending(q, person.id, null);
      await endDelegationsFor(q, person.id, null);
      const machines = await q<{ id: string }>("select id from machines where owner_id=$1 and revoked_at is null for update", [person.id]);
      const revoked = await revokeMachines(q, machines.map((m) => m.id));
      for (const machine of revoked.rows) {
        const [project] = await q<{ name: string }>("select name from projects where id=$1", [machine.project_id]);
        await audit(q, { action: "machine_revoked", topic: "machine", actorName: "ระบบ", target: machine.name, projectId: machine.project_id, projectName: project?.name, detail: { reason: "account_expired" } });
      }
      await q("delete from pair_codes where used_at is null and (created_by=$1 or owner_id=$1)", [person.id]);
      await q("update users set disabled_at=now() where id=$1 and disabled_at is null", [person.id]);
      await audit(q, { action: "account_expired", topic: "account", actorName: "ระบบ", target: person.name, detail: { sessions: sessions.length, machines: revoked.machines, stopped: stopped + revoked.stopped } });
    }
  });
}

export const accountIsExpired = (expiresOn: string | Date | null | undefined) => {
  if (!expiresOn) return false;
  const today = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
  const value = expiresOn instanceof Date ? expiresOn.toISOString().slice(0, 10) : expiresOn.slice(0, 10);
  return value < today;
};
export const validExpiryDate = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  try { return new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value; } catch { return false; }
};
