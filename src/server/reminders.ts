import "server-only";
import { gateWaiters } from "./core";
import { sql, tx } from "./db";
import { sendMailJobs } from "./mail";
import { notify } from "./notifications";
import { questionWaiters } from "./questions";
import { enqueueWebhook, sendWebhookJobs } from "./webhooks";

/** ตั้งเป็น 0 เพื่อปิด */
const hours = (value: string | undefined, fallback: number) => {
  const n = value === undefined || value === "" ? fallback : Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** เตือนเฉพาะ 8:00 ถึง 20:00 จันทร์ถึงศุกร์ เวลาไทย นอกช่วงนั้นรอส่งรอบถัดไป ตั้ง AWFLOW_REMIND_WINDOW=always เพื่อส่งตลอด */
export function inRemindWindow(now: Date, setting = process.env.AWFLOW_REMIND_WINDOW) {
  if (setting === "always") return true;
  const [, from = 8, to = 20] = /^(\d{1,2})-(\d{1,2})$/.exec(setting ?? "")?.map(Number) ?? [];
  const local = new Date(now.getTime() + 7 * 36e5), day = local.getUTCDay(), hour = local.getUTCHours();
  return day >= 1 && day <= 5 && hour >= from && hour < to;
}

const SOURCES = [
  { table: "gates", since: "opened_at", path: "gates" },
  { table: "questions", since: "asked_at", path: "questions" },
] as const;

/** ครบเวลาแรกเตือนคนที่กดได้ ครบเวลาที่สองบอกผู้ดูแลโปรเจกต์ อย่างละครั้งต่อรอบ */
export async function remindWaiting(now = new Date()) {
  if (!inRemindWindow(now)) return;
  const late = hours(process.env.AWFLOW_ESCALATE_HOURS, 24);
  const levels = [
    { column: "reminded_at", after: hours(process.env.AWFLOW_REMIND_HOURS, 4), kind: "reminder" },
    { column: "escalated_at", after: late, kind: "overdue" },
  ] as const;
  for (const { table, since, path } of SOURCES) for (const { column, after, kind } of levels) {
    if (!after) continue;
    const pending = `x.closed_at is null and x.${since} <= now() - ($1::float8 * interval '1 hour') and (x.${column} is null or x.${column} < x.${since})`;
    const due = await sql<{ id: string }>(`select x.id from ${table} x join works w on w.id=x.work_id join projects p on p.id=w.project_id where not p.demo and ${pending}`, [after]);
    for (const { id } of due) await tx(async (q) => {
      // ล็อกแถวไว้ ถ้ามีหลายเครื่องรันพร้อมกันจะเตือนแค่ครั้งเดียว
      const [row] = await q<{ version: number; stage: string | null; unit: string | null; work: string; project_id: string; very_old: boolean }>(`select x.version,x.stage,x.unit,w.data->>'label' as work,w.project_id,x.${since} <= now() - ($3::float8 * interval '1 hour') as very_old
        from ${table} x join works w on w.id=x.work_id where x.id=$2 and ${pending} for update of x skip locked`, [after, id, late || 1e6]);
      if (!row) return;
      let waiting: string[];
      if (table === "gates") {
        const state = await gateWaiters(q, id);
        if (!state || state.live) return;
        waiting = state.members.filter((m) => m.mine).map((m) => m.userId);
      } else {
        const state = await questionWaiters(q, id);
        if (!state || state.answered) return;
        waiting = state.userIds;
      }
      const to = kind === "reminder" ? waiting : (await q<{ user_id: string }>("select m.user_id from members m join users u on u.id=m.user_id where m.project_id=$1 and m.is_admin and u.disabled_at is null", [row.project_id])).map((m) => m.user_id);
      const href = `/${path}/${id}`;
      for (const userId of to) await notify(q, userId, kind, `${id}:${row.version}`, row.work, href, row.project_id);
      // เรื่องเก่าที่เกินทั้งสองเวลาแล้ว ส่งเข้าช่องทีมครั้งเดียวพอ
      if (kind === "overdue" || !row.very_old) await enqueueWebhook(q, row.project_id, "waiting.reminder", { work: row.work, stage: row.stage, unit: row.unit, hours: after, href });
      await q(`update ${table} set ${column}=now() where id=$1`, [id]);
    });
  }
}

const state = globalThis as typeof globalThis & { __awflowReminders?: ReturnType<typeof setInterval> };

/** ตรวจทุกนาที ไม่ต้องรอให้มีคนเปิดเว็บ */
export function startReminders() {
  state.__awflowReminders ??= setInterval(() => {
    remindWaiting().then(() => Promise.all([sendMailJobs(), sendWebhookJobs()])).catch(console.error);
  }, 60_000);
  state.__awflowReminders.unref?.();
}
