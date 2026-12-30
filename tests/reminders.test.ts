import { beforeEach, expect, test } from "vitest";
import type { SnapshotQuestion, WorkSnapshot } from "../packages/connector/src/protocol";
import { ingest } from "@/server/core";
import { json, sql } from "@/server/db";
import { inRemindWindow, remindWaiting } from "@/server/reminders";
import { overview } from "@/server/views";

const hoursAgo = (n: number) => new Date(Date.now() - n * 36e5).toISOString();
const work = (askedAt: string): WorkSnapshot => {
  const q: SnapshotQuestion = { key: "ask-1", type: "stage-question", stage: "functional-design", unit: null, askedAt, digest: "q1", context: "", items: [{ key: "Q1", title: "Pick", body: "", multi: false, options: [{ value: "A", label: "A" }] }] };
  return { space: "default", dir: "w1", label: "Refund", description: null, scope: null, lifecycle: "in-flight", completed: 0, planned: 1,
    currentStage: { slug: "functional-design", name: "Functional Design" }, lastActivity: askedAt, hasSession: true, owner: null,
    openQuestions: [], units: [], trace: [], issues: [], phases: [], events: [], docs: [], gates: [], questions: [q], closed: [] };
};
const notices = () => sql<{ user_id: string; kind: string; read_at: Date | null }>("select user_id,kind,read_at from notifications where kind in ('reminder','overdue') order by kind,user_id");

beforeEach(async () => {
  // เทสต์ต้องไม่ขึ้นกับเวลาที่รัน
  process.env.AWFLOW_REMIND_WINDOW = "always";
  await sql("truncate users, projects, machines cascade");
  for (const id of ["boss", "po"]) await sql("insert into users (id,username,name,password_hash) values ($1,$1,$1,'x')", [id]);
  await sql("insert into projects (id,name) values ('p','P')");
  await sql("insert into members (project_id,user_id,roles,is_admin) values ('p','boss','[]',true),('p','po',$1,false)", [json(["PO"])]);
  await sql("insert into machines (id,project_id,name,token_hash,last_seen_at) values ('m','p','M','m',now())");
  await sql("insert into webhooks (id,project_id,url,secret,events) values ('h','p','https://example.com/x','s',$1)", [json(["waiting.reminder"])]);
});

test("ยังไม่ครบเวลา ไม่เตือน", async () => {
  await ingest("p", "m", [work(hoursAgo(1))]);
  await remindWaiting();
  expect(await notices()).toEqual([]);
});

test("ครบ 4 ชั่วโมงเตือนคนที่ตอบได้ครั้งเดียว และส่ง webhook", async () => {
  await ingest("p", "m", [work(hoursAgo(5))]);
  await remindWaiting();
  await remindWaiting();
  expect((await notices()).map((n) => [n.user_id, n.kind])).toEqual([["po", "reminder"]]);
  expect(await sql("select 1 from webhook_jobs where event='waiting.reminder'")).toHaveLength(1);
});

test("ครบ 24 ชั่วโมงบอกผู้ดูแลโปรเจกต์ด้วย และเมื่อเรื่องปิด การเตือนของคนตอบถือว่าอ่านแล้ว", async () => {
  await ingest("p", "m", [work(hoursAgo(25))]);
  await remindWaiting();
  expect((await notices()).map((n) => [n.user_id, n.kind])).toEqual([["boss", "overdue"], ["po", "reminder"]]);
  expect(await sql("select 1 from webhook_jobs where event='waiting.reminder'")).toHaveLength(1);
  const next = work(hoursAgo(25)); next.questions = []; next.closed = [{ key: "ask-1", outcome: "answered", at: hoursAgo(0) }];
  await ingest("p", "m", [next]);
  expect((await notices()).find((n) => n.kind === "reminder")?.read_at).not.toBeNull();
  await remindWaiting();
  expect(await notices()).toHaveLength(2);
});

test("เตือนเฉพาะเวลาทำงานไทย", () => {
  const at = (iso: string) => inRemindWindow(new Date(iso), "");
  expect([at("2026-12-31T08:00:00+07:00"), at("2026-12-31T19:59:00+07:00")]).toEqual([true, true]);
  expect([at("2026-12-31T02:00:00+07:00"), at("2026-12-31T20:00:00+07:00"), at("2027-01-02T10:00:00+07:00")]).toEqual([false, false, false]);
  expect(inRemindWindow(new Date("2027-01-02T02:00:00+07:00"), "always")).toBe(true);
});

test("ภาพรวมบอกเวลาจากกดจนถึงแชตและถึง agent", async () => {
  await ingest("p", "m", [work(hoursAgo(1))]);
  const [{ id }] = await sql<{ id: string }>("select id from questions");
  await sql("insert into answers (id,question_id,user_id,user_name,digest,items,message,status,created_at,sent_at,confirmed_at) values ('a',$1,'po','po','q1','[]','m','confirmed',now()-interval '10 minutes',now()-interval '10 minutes'+interval '30 seconds',now()-interval '8 minutes')", [id]);
  const d = await overview({ id: "boss", username: "boss", name: "boss", is_admin: false }, null);
  expect(d.speed).toMatchObject({ sent: 1, withinMinute: 1, confirmed: 1 });
  expect([Math.round(d.speed.chatSeconds!), Math.round(d.speed.agentSeconds!)]).toEqual([30, 120]);
});
