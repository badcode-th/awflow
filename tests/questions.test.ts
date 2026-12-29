import { beforeEach, expect, test } from "vitest";
import type { SnapshotGate, SnapshotQuestion, WorkSnapshot } from "../packages/connector/src/protocol";
import type { User } from "@/server/auth";
import { answerMessage, answerQuestion, questionDetail, questionItems, retryAnswer } from "@/server/questions";
import { decide, ingest, jobsFor, reportDelivery } from "@/server/core";
import { json, sql } from "@/server/db";

const T0 = "2026-12-29T01:00:00.000Z", T1 = "2026-12-29T02:00:00.000Z";
const person: User = { id: "person", username: "person", name: "Person", is_admin: false };
const other: User = { id: "other", username: "other", name: "Other", is_admin: false };

const question = (digest = "q1"): SnapshotQuestion => ({
  key: "ask-1", type: "stage-question", stage: "functional-design", unit: null, askedAt: T0, digest,
  context: "เลือกหนึ่งข้อ", items: [{ key: "Q1", title: "เลือก", body: "", multi: false, options: [{ value: "A", label: "A" }, { value: "B", label: "B" }] }],
});
const work = (q: SnapshotQuestion | null = question()): WorkSnapshot => ({
  space: "default", dir: "w1", label: "งาน", description: null, scope: null, lifecycle: "in-flight", completed: 0, planned: 1,
  currentStage: { slug: "functional-design", name: "Functional Design" }, lastActivity: T0, hasSession: true, owner: null,
  openQuestions: [], units: [], trace: [], issues: [], phases: [], events: [], docs: [], gates: [], questions: q ? [q] : [], closed: [],
});

beforeEach(async () => {
  await sql("truncate users, projects, machines cascade");
  for (const u of [person, other]) await sql("insert into users (id,username,name,password_hash) values ($1,$1,$1,'x')", [u.id]);
  await sql("insert into projects (id,name) values ('p','P')");
  await sql("insert into members (project_id,user_id,roles) values ('p','person',$1),('p','other',$1)", [json(["PO"])]);
  await sql("insert into machines (id,project_id,name,token_hash,last_seen_at) values ('m','p','M','m',now())");
});

test("ingests, answers, formats and routes a question job", async () => {
  await ingest("p", "m", [work()]);
  const [item] = await questionItems(person);
  expect(item).toMatchObject({ type: "stage-question", count: 1, canAnswer: true, answer: null });
  const detail = await questionDetail(person, item.id);
  const result = await answerQuestion(item.id, person, detail.digest, [{ key: "Q1", values: ["A"], text: "เพราะเหมาะกว่า" }]);
  expect(result.serial).toBe(1);
  const [row] = await sql<{ message: string; status: string }>("select message,status from answers where question_id=$1", [item.id]);
  expect(row).toMatchObject({ status: "queued", message: expect.stringMatching(/^Q1: A\. เพราะเหมาะกว่า\n\n\(/) });
  expect((await jobsFor("m"))[0]).toMatchObject({ kind: "answer", gateKey: "ask-1", stage: "functional-design" });
});

test("one parallel answer wins and a changed digest makes queued answers stale", async () => {
  await ingest("p", "m", [work()]);
  const [item] = await questionItems(person);
  const results = await Promise.allSettled([
    answerQuestion(item.id, person, "q1", [{ key: "Q1", values: ["A"], text: "" }]),
    answerQuestion(item.id, other, "q1", [{ key: "Q1", values: ["B"], text: "" }]),
  ]);
  expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  await ingest("p", "m", [work(question("q2"))]);
  expect((await sql<{ status: string }>("select status from answers"))[0].status).toBe("stale");
});

test("finished answer on an open non-chat question fails, then answered close confirms it", async () => {
  await ingest("p", "m", [work()]);
  const [item] = await questionItems(person);
  await answerQuestion(item.id, person, "q1", [{ key: "Q1", values: ["A"], text: "" }]);
  const [job] = await jobsFor("m");
  await reportDelivery("m", job.id, { status: "sent" });
  await reportDelivery("m", job.id, { status: "finished" });
  expect((await sql<{ status: string; error: string }>("select status,error from answers"))[0]).toMatchObject({ status: "failed", error: "agent จบการทำงานแล้ว แต่ AI-DLC ยังไม่บันทึกคำตอบนี้" });
  await sql("update answers set status='sent'");
  const next = work(null); next.closed = [{ key: "ask-1", outcome: "answered", at: T1 }];
  await ingest("p", "m", [next]);
  expect((await sql<{ status: string }>("select status from answers"))[0].status).toBe("confirmed");
});

test("ข้อความคำตอบตรงกับที่ AI-DLC อ่าน", () => {
  const opt = [{ value: "A", label: "a" }, { value: "C", label: "c" }], q = (key: string) => ({ key, title: "", body: "", options: opt, multi: true });
  const first = (items: ReturnType<typeof q>[], answers: { key: string; values: string[]; text: string }[]) => answerMessage(items, answers, "ก", 7).split("\n\n(Reference only")[0];
  expect(first([q("Q1"), q("Q2"), q("Q3")], [{ key: "Q1", values: ["A"], text: "" }, { key: "Q2", values: ["A", "C"], text: "" }, { key: "Q3", values: [], text: "อื่น" }])).toBe("Q1: A\nQ2: A, C\nQ3: X. อื่น");
  expect(first([q("answer")], [{ key: "answer", values: ["Looks correct"], text: "" }])).toBe("Looks correct");
  expect(first([q("answer")], [{ key: "answer", values: ["Request changes"], text: "เพิ่ม QA" }])).toBe("Request changes: เพิ่ม QA");
  expect(first([q("answer")], [{ key: "answer", values: [], text: "ต่อเลย" }])).toBe("ต่อเลย");
});

test("แผนและ Unit ใช้ผลของตัวเอง และไม่ค้างเปิดเมื่อไม่มีผล", async () => {
  const gate = (key: string, kind: "plan" | "unit", unit: string): SnapshotGate => ({ key, stage: "code-generation", kind, unit, context: "ผลทดสอบ", openedAt: T0, round: 1, digest: `d-${key}`, docs: [] });
  await sql("update members set roles=$1", [json(["PO", "BA", "UX", "Tech Lead", "QA"])]);
  await sql("update projects set owner_can_approve=true, one_many_roles=true");
  await ingest("p", "m", [{ ...work(null), gates: [gate("q:p1", "plan", "u1"), gate("q:u1", "unit", "u1"), gate("q:lost", "unit", "u2")] }]);
  const rows = await sql<{ id: string; gate_key: string; digest: string; version: number }>("select * from gates order by gate_key");
  expect(rows.map((x) => x.version)).toEqual([1, 1, 1]);
  await decide(rows[1].id, person, { kind: "approve", digest: rows[1].digest, note: "" });
  const [job] = await jobsFor("m");
  expect(job.message).toMatch(/^Approve Plan\n\n.*Unit u1/);
  await reportDelivery("m", job.id, { status: "sent" });
  await ingest("p", "m", [{ ...work(null), lastActivity: T1, closed: [{ key: "q:p1", outcome: "approved", at: T1 }, { key: "q:u1", outcome: "changed", at: T1 }] }]);
  expect((await sql<{ gate_key: string; outcome: string }>("select gate_key,outcome from gates order by gate_key")).map((x) => x.outcome)).toEqual(["closed", "approved", "changed"]);
  expect((await sql<{ status: string }>("select status from deliveries"))[0].status).toBe("confirmed");
});

test("กฎการตอบ: คนนอก คนไม่มีบทบาท ตัวเลือกผิด และแชต", async () => {
  await ingest("p", "m", [work()]);
  const [item] = await questionItems(person);
  const say = (values: string[], text = "", digest = "q1", u = person) => answerQuestion(item.id, u, digest, [{ key: "Q1", values, text }]);
  await expect(say(["Z"])).rejects.toMatchObject({ status: 400 });
  await expect(say(["A", "B"])).rejects.toMatchObject({ status: 400 });
  await expect(say([])).rejects.toMatchObject({ status: 400 });
  await expect(say(["A"], "", "old")).rejects.toMatchObject({ status: 409, code: "changed" });
  await sql("update members set roles='[]' where user_id='other'");
  await expect(say(["A"], "", "q1", other)).rejects.toMatchObject({ status: 403 });
  await sql("delete from members where user_id='other'");
  await expect(questionDetail(other, item.id)).rejects.toMatchObject({ status: 404 });
  await ingest("p", "m", [{ ...work({ ...question(), key: "chat:1", type: "chat", items: [{ key: "answer", title: "agent รอคำตอบ", body: "", options: [], multi: false }] }), lastActivity: T1 }]);
  const chat = (await questionItems(person))[0];
  await answerQuestion(chat.id, person, "q1", [{ key: "answer", values: [], text: "ต่อเลย" }]);
  const [job] = await jobsFor("m");
  await reportDelivery("m", job.id, { status: "sent" });
  await reportDelivery("m", job.id, { status: "failed", error: "x" });
  await retryAnswer(job.id, person);
  await reportDelivery("m", job.id, { status: "sent" });
  await reportDelivery("m", job.id, { status: "finished" });
  expect((await sql<{ status: string }>("select status from answers"))[0].status).toBe("confirmed");
});
