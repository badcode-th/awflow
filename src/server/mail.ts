import "server-only";
import nodemailer from "nodemailer";
import { after } from "next/server";
import { t } from "@/lib/i18n";
import { HttpError } from "./http";
import { newId } from "./auth";
import { sql, tx, type Sql } from "./db";

export const mailAvailable = () => Boolean(process.env.AWFLOW_SMTP_URL && process.env.AWFLOW_MAIL_FROM && process.env.AWFLOW_URL);

export function parseEmail(value: unknown, nullable = false): string | null {
  if (value === null && nullable) return null;
  if (typeof value !== "string" || !value.trim()) throw new HttpError(400, "อีเมลไม่ถูกต้อง");
  const email = value.trim().toLowerCase();
  if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "อีเมลไม่ถูกต้อง");
  return email;
}

const cleanHeader = (value: string) => value.replace(/[\r\n]+/g, " ").trim().slice(0, 998);
const link = (href: string) => process.env.AWFLOW_URL ? new URL(href, process.env.AWFLOW_URL).toString() : href;
const title = (kind: string) => kind === "reminder" ? t("ยังรอคุณอยู่", "Still waiting for you") : kind === "overdue" ? t("มีเรื่องค้างนานในโปรเจกต์ที่คุณดูแล", "Something has waited too long in your project") : kind === "gate" ? t("รออนุมัติ", "Waiting for approval") : kind === "question" ? t("agent มีคำถาม", "The agent has a question") : kind === "held" ? t("รอเจ้าของเครื่องอนุญาต", "Waiting for the machine owner") : kind === "failed" ? t("ส่งให้ agent ไม่สำเร็จ", "Could not send to the agent") : kind === "changed" ? t("มีฉบับใหม่ให้ดู", "There is a newer version to read") : kind === "delegated" ? t("ได้รับมอบบทบาท", "You received a role delegation") : t("เปลี่ยนผู้รับผิดชอบงาน", "Work responsibility changed");
const safeError = (error: unknown) => {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(process.env.AWFLOW_SMTP_URL ?? "\u0000", "[smtp]").replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi, "$1***@").replace(/[\r\n]+/g, " ").slice(0, 500);
};

async function projectIsDemo(q: Sql, ref: string, href: string, projectId?: string) {
  const [row] = await q<{ demo: boolean }>(`select p.demo from projects p where p.id=$3::text or
    exists (select 1 from gates g join works w on w.id=g.work_id where w.project_id=p.id and g.id=substring($1::text from '^/gates/([^/?#]+)')) or
    exists (select 1 from questions x join works w on w.id=x.work_id where w.project_id=p.id and x.id=substring($1::text from '^/questions/([^/?#]+)')) or
    exists (select 1 from works w where w.project_id=p.id and w.id=substring($1::text from '^/works/([^/?#]+)')) or
    exists (select 1 from deliveries d join gates g on g.id=d.gate_id join works w on w.id=g.work_id where w.project_id=p.id and d.id=$2::text) or
    exists (select 1 from answers a join questions x on x.id=a.question_id join works w on w.id=x.work_id where w.project_id=p.id and a.id=$2::text) or
    exists (select 1 from delegations d where d.project_id=p.id and d.id=$2::text)
    limit 1`, [href, ref, projectId ?? null]);
  return Boolean(row?.demo);
}

export async function enqueueNoticeMail(q: Sql, notificationId: string, userId: string, kind: string, work: string, href: string, ref: string, projectId?: string) {
  if (!mailAvailable()) return;
  const [user] = await q<{ email: string | null; email_on: boolean; disabled_at: Date | null; expires_on: string | null }>(
    "select email,email_on,disabled_at,expires_on::text as expires_on from users where id=$1", [userId]);
  if (!user?.email || !user.email_on || user.disabled_at || user.expires_on && user.expires_on < new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10)) return;
  if (await projectIsDemo(q, ref, href, projectId)) return;
  const subject = cleanHeader(`awflow: ${title(kind)} - ${work}`);
  const body = `${title(kind)}\n\n${work}\n${link(href)}`;
  await q(`insert into mail_queue (id,notification_id,user_id,to_email,subject,body)
    values ($1,$2,$3,$4,$5,$6)
    on conflict (notification_id) do update set to_email=excluded.to_email,subject=excluded.subject,body=excluded.body,
      status='queued',attempts=0,next_at=now(),claimed_at=null,last_error=null`, [newId(), notificationId, userId, cleanHeader(user.email), subject, body]);
}

const transport = () => nodemailer.createTransport({ url: process.env.AWFLOW_SMTP_URL!, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 });

export async function sendMailJobs() {
  if (!mailAvailable()) return;
  await sql("update mail_queue set status='queued',claimed_at=null where status='sending' and claimed_at < now() - interval '1 minute'");
  for (;;) {
    const job = await tx(async (q) => {
      const [row] = await q<{ id: string; user_id: string; to_email: string; subject: string; body: string; attempts: number }>(`select m.id,m.user_id,m.to_email,m.subject,m.body,m.attempts
        from mail_queue m join notifications n on n.id=m.notification_id join users u on u.id=m.user_id
        where m.status='queued' and m.next_at<=now() and n.read_at is null and u.disabled_at is null
          and (u.expires_on is null or u.expires_on >= (now() at time zone 'Asia/Bangkok')::date)
        order by m.created_at for update of m skip locked limit 1`);
      if (!row) return null;
      await q("update mail_queue set status='sending',claimed_at=now() where id=$1", [row.id]);
      return row;
    });
    if (!job) return;
    try {
      const [live] = await sql<{ email: string }>(`select u.email from users u join mail_queue m on m.user_id=u.id join notifications n on n.id=m.notification_id
        where m.id=$1 and n.read_at is null and u.email_on and u.email=m.to_email and u.disabled_at is null
          and (u.expires_on is null or u.expires_on >= (now() at time zone 'Asia/Bangkok')::date)`, [job.id]);
      if (!live) {
        await sql("update mail_queue set status='sent',claimed_at=null where id=$1", [job.id]);
        continue;
      }
      await transport().sendMail({ from: cleanHeader(process.env.AWFLOW_MAIL_FROM!), to: cleanHeader(job.to_email), subject: cleanHeader(job.subject), text: job.body });
      await sql("update mail_queue set status='sent',attempts=attempts+1,claimed_at=null,last_error=null where id=$1", [job.id]);
    } catch (error) {
      const attempts = job.attempts + 1, message = safeError(error);
      if (attempts >= 5) await sql("update mail_queue set status='failed',attempts=$2,last_error=$3,claimed_at=null where id=$1", [job.id, attempts, message]);
      else await sql("update mail_queue set status='queued',attempts=$2,next_at=now()+($3::int * interval '30 seconds'),last_error=$4,claimed_at=null where id=$1", [job.id, attempts, 4 ** (attempts - 1), message]);
    }
  }
}

export async function sendTestMail(email: string, name: string) {
  if (!mailAvailable()) throw new HttpError(503, "ยังไม่ได้ตั้งค่าอีเมล");
  const subject = cleanHeader(t("awflow อีเมลทดสอบ", "awflow test email"));
  const body = `${subject}\n\n${name}\n${link("/account")}`;
  await transport().sendMail({ from: cleanHeader(process.env.AWFLOW_MAIL_FROM!), to: cleanHeader(email), subject, text: body });
}

export async function mailStatus() {
  if (!mailAvailable()) return { available: false, waiting: 0, lastError: null };
  const [waiting] = await sql<{ n: number }>("select count(*)::int as n from mail_queue where status in ('queued','sending')");
  const [error] = await sql<{ last_error: string | null }>("select last_error from mail_queue where last_error is not null and created_at > now() - interval '7 days' order by created_at desc limit 1");
  return { available: true, waiting: waiting?.n ?? 0, lastError: error?.last_error ?? null };
}

export function scheduleMailSend() {
  if (!mailAvailable()) return;
  try { after(() => sendMailJobs()); }
  catch { sendMailJobs().catch(() => undefined); }
}
