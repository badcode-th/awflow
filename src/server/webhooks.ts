import "server-only";
import { t } from "@/lib/i18n";
import { createHmac, randomBytes } from "node:crypto";
import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { after } from "next/server";
import { stageName } from "@/lib/stages";
import type { Webhook, WebhookEvent } from "@/lib/types";
import { newId } from "./auth";
import { json, sql, tx, type Sql } from "./db";
import { HttpError } from "./http";

const EVENTS: WebhookEvent[] = ["gate.opened", "gate.closed", "question.opened", "delivery.failed", "waiting.reminder", "issue.opened"];
const block = (...ranges: string[]) => {
  const list = new net.BlockList();
  for (const r of ranges) { const [ip, bits] = r.split("/"); list.addSubnet(ip, Number(bits), net.isIPv6(ip) ? "ipv6" : "ipv4"); }
  return list;
};
const LINK_LOCAL = block("169.254.0.0/16", "fe80::/10");
const NOT_PUBLIC = block("0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/3");
/** IPv6 ให้เฉพาะช่วงสาธารณะ 2000::/3 และตัดช่วงที่ห่อที่อยู่ IPv4 หรือไว้ทำเอกสาร */
const PUBLIC6 = block("2000::/3"), WRAPPED6 = block("2001::/23", "2001:db8::/32", "2002::/16");
const mapped4 = (ip: string) => {
  const host = net.isIPv6(ip) ? new URL(`http://[${ip}]`).hostname.slice(1, -1) : "";
  const m = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16)].flatMap((x) => [x >> 8, x & 255]).join(".") : ip;
};
export const isPrivateAddress = (raw: string) => {
  const ip = mapped4(raw);
  return net.isIPv4(ip) ? NOT_PUBLIC.check(ip) : !PUBLIC6.check(ip, "ipv6") || WRAPPED6.check(ip, "ipv6");
};
const forbidden = (raw: string) => {
  const ip = mapped4(raw);
  return allowPrivate() ? LINK_LOCAL.check(ip, net.isIPv4(ip) ? "ipv4" : "ipv6") : isPrivateAddress(ip);
};
const allowPrivate = () => process.env.AWFLOW_WEBHOOK_ALLOW_PRIVATE === "1";

export function validateEvents(value: unknown): WebhookEvent[] {
  if (!Array.isArray(value) || !value.length || value.some((x) => !EVENTS.includes(x as WebhookEvent))) throw new HttpError(400, "เหตุการณ์ webhook ไม่ถูกต้อง");
  return [...new Set(value)] as WebhookEvent[];
}

/** ที่อยู่ที่ยอมให้ต่อ ถ้ามีที่อยู่ต้องห้ามปนมาแม้แต่ตัวเดียวถือว่าใช้ไม่ได้ทั้งหมด */
async function resolve(hostname: string) {
  const host = hostname.replace(/^\[|\]$/g, "");
  const found = net.isIP(host) ? [{ address: host, family: net.isIP(host) }] : await dns.lookup(host, { all: true });
  return found.some((x) => forbidden(x.address)) ? [] : found;
}

export async function validateWebhookUrl(value: unknown) {
  if (typeof value !== "string" || value.length > 2000) throw new HttpError(400, "ที่อยู่ webhook ไม่ถูกต้อง");
  let u: URL;
  try { u = new URL(value); } catch { throw new HttpError(400, "ที่อยู่ webhook ไม่ถูกต้อง"); }
  if (!u.hostname || u.username || u.password || u.protocol !== "https:" && !(allowPrivate() && u.protocol === "http:")) throw new HttpError(400, "webhook ต้องใช้ https");
  if (!(await resolve(u.hostname).catch(() => [])).length) throw new HttpError(400, "ที่อยู่ webhook ใช้ไม่ได้");
  return u.toString();
}

export const maskedWebhookUrl = (value: string) => {
  try { const u = new URL(value); return `${u.origin}/***`; }
  catch { return "***"; }
};

const link = (path: string) => (process.env.AWFLOW_URL ? new URL(path, process.env.AWFLOW_URL).toString() : path);
const TITLE = (event: WebhookEvent, outcome?: string, hours?: number) => event === "issue.opened" ? t("มีปัญหาใหม่จากระบบ", "New problem reported") : event === "waiting.reminder" ? t(`ค้างเกิน ${hours} ชั่วโมง`, `Waiting for over ${hours} hours`) : event === "gate.opened" ? t("รออนุมัติ", "Waiting for approval") : event === "question.opened" ? t("agent มีคำถาม", "The agent has a question") : event === "delivery.failed" ? t("ส่งผลให้ agent ไม่สำเร็จ", "A decision did not reach the agent")
  : outcome === "approved" ? t("อนุมัติแล้ว", "Approved") : outcome === "changed" ? t("ขอแก้ไขแล้ว", "Changes requested") : t("ปิดแล้ว", "Closed");
const line = (parts: (string | null)[]) => parts.filter(Boolean).join(", ").replace(/\s+/g, " ").slice(0, 1000);

/** จดงานส่งไว้ใน transaction เดียวกับเหตุการณ์ ไม่มีเนื้อหาเอกสาร */
export async function enqueueWebhook(q: Sql, projectId: string, event: WebhookEvent, data: { work: string; stage: string | null; unit: string | null; outcome?: string; hours?: number; href: string }) {
  const hooks = await q<{ id: string; project: string }>("select h.id,p.name as project from webhooks h join projects p on p.id=h.project_id where h.project_id=$1 and h.enabled and not p.demo and h.events @> to_jsonb($2::text)", [projectId, event]);
  const stage = data.stage ? stageName(data.stage) : null, title = TITLE(event, data.outcome, data.hours), url = link(data.href);
  for (const h of hooks) await q("insert into webhook_jobs (id,webhook_id,event,payload) values ($1,$2,$3,$4)", [newId(), h.id, event,
    json({ project: h.project, work: data.work, stage: data.stage, title, url, text: `${line([title, data.work, stage, data.unit && `Unit ${data.unit}`, h.project])} ${url}` })]);
}
export const testPayload = (project: string, projectId: string) => {
  const title = t("ข้อความทดสอบจาก awflow", "Test message from awflow"), url = link(`/settings/${projectId}`);
  return { project, work: null, stage: null, title, url, text: `${line([title, project])} ${url}` };
};

async function send(url: string, secret: string, body: string, timestamp: string) {
  const target = new URL(url);
  // ต่อเฉพาะที่อยู่ที่ตรวจแล้วในรอบนี้ ชื่อเดิมที่เปลี่ยนไปชี้เครื่องภายในทีหลังจึงใช้ไม่ได้
  const found = await resolve(target.hostname);
  if (!found.length || target.protocol !== "https:" && !allowPrivate()) throw new Error("address not allowed");
  const lookup = ((_host: string, options: { all?: boolean }, done: (e: null, a: unknown, family?: number) => void) =>
    options.all ? done(null, found) : done(null, found[0].address, found[0].family)) as net.LookupFunction;
  return new Promise<number>((ok, fail) => {
    const request = (target.protocol === "https:" ? https : http).request(target, {
      method: "POST", lookup, agent: false, signal: AbortSignal.timeout(5000),
      headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body), "x-awflow-signature": `sha256=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`, "x-awflow-timestamp": timestamp },
    }, (response) => { ok(response.statusCode ?? 0); response.destroy(); });
    request.on("error", fail);
    request.end(body);
  });
}

export async function sendWebhookJobs() {
  await sql("update webhook_jobs set status='queued',claimed_at=null where status='sending' and claimed_at < now() - interval '1 minute'");
  await sql("delete from webhook_jobs where created_at < now() - interval '30 days'");
  for (;;) {
    const job = await tx(async (q) => {
      const [row] = await q<{ id: string; webhook_id: string; event: string; payload: Record<string, unknown>; secret: string; url: string; attempts: number }>(`select j.id,j.webhook_id,j.event,j.payload,w.secret,w.url,j.attempts
        from webhook_jobs j join webhooks w on w.id=j.webhook_id where j.status='queued' and j.next_at<=now() and (w.enabled or j.event='test')
        order by j.created_at for update of j skip locked limit 1`);
      if (!row) return null;
      await q("update webhook_jobs set status='sending',claimed_at=now() where id=$1", [row.id]);
      return row;
    });
    if (!job) return;
    const at = new Date().toISOString(), body = JSON.stringify({ id: job.id, event: job.event, at, ...job.payload });
    try {
      const status = await send(job.url, job.secret, body, at);
      if (status < 200 || status >= 300) throw new Error(`HTTP ${status}`);
      await sql("update webhook_jobs set status='sent',attempts=attempts+1,claimed_at=null where id=$1", [job.id]);
      await sql("update webhooks set last_at=now(),last_error=null where id=$1", [job.webhook_id]);
    } catch (e) {
      const attempts = job.attempts + 1;
      if (attempts >= 5) {
        await sql("update webhook_jobs set status='failed',attempts=$2,last_error=$3,claimed_at=null where id=$1", [job.id, attempts, (e as Error).message.slice(0, 200)]);
        await sql("update webhooks set last_at=now(),last_error=$2 where id=$1", [job.webhook_id, (e as Error).message.slice(0, 200)]);
      } else {
        await sql("update webhook_jobs set status='queued',attempts=$2,next_at=now()+($3::int * interval '30 seconds'),last_error=$4,claimed_at=null where id=$1", [job.id, attempts, 4 ** (attempts - 1), (e as Error).message.slice(0, 200)]);
      }
    }
  }
}

export function scheduleWebhookSend() {
  try { after(() => sendWebhookJobs()); }
  catch { sendWebhookJobs().catch(console.error); }
}

export function webhookView(row: { id: string; url: string; events: WebhookEvent[]; enabled: boolean; last_at: Date | null; last_error: string | null }): Webhook {
  return { id: row.id, url: maskedWebhookUrl(row.url), events: row.events, enabled: row.enabled, lastAt: row.last_at?.toISOString() ?? null, lastError: row.last_error };
}

export const webhookSecret = () => randomBytes(32).toString("base64url");
