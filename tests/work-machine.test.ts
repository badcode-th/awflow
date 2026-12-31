import { beforeEach, expect, test } from "vitest";
import { ingest } from "@/server/core";
import { sql } from "@/server/db";
import { workDetail } from "@/server/views";
import { moveWorkMachine } from "@/server/works";
import type { WorkSnapshot } from "../packages/connector/src/protocol";

const snap = (hasSession: boolean, minute: number) => ({ space: "default", dir: "w", label: "W", docs: [], gates: [], questions: [], closedQuestions: [], openQuestions: [], events: [], stages: [], units: [], phases: [], issues: [], trace: [], planned: 1, completed: 0, lastActivity: `2026-01-01T00:0${minute}:00.000Z`, hasSession }) as unknown as WorkSnapshot;
const work = async () => (await sql<{ id: string; session_machine_id: string; other_session_machine_id: string | null }>("select id,session_machine_id,other_session_machine_id from works"))[0];
const user = (id: string) => ({ id, name: id }) as Parameters<typeof moveWorkMachine>[1];

beforeEach(async () => {
  await sql("truncate users, projects, machines cascade");
  await sql("insert into users (id,username,name,password_hash) values ('a','a','a','x'),('b','b','b','x')");
  await sql("insert into projects (id,name) values ('p','P')");
  await sql(`insert into members (project_id,user_id,roles) values ('p','a','[]'),('p','b','[]')`);
  await sql("insert into machines (id,project_id,name,owner_id,token_hash) values ('ma','p','A','a','1'),('mb','p','B','b','2')");
});

test("เครื่องที่สองเปิดแชตงานเดียวกัน คำตอบยังเข้าเครื่องเดิมจนกว่าเจ้าของเครื่องใหม่กดย้าย", async () => {
  await ingest("p", "ma", [snap(true, 1)]);
  await ingest("p", "mb", [snap(true, 2)]);
  const w = await work();
  expect([w.session_machine_id, w.other_session_machine_id]).toEqual(["ma", "mb"]);
  expect((await workDetail(user("b"), w.id)).otherChat).toEqual({ from: "A", to: "B", canMove: true });
  await expect(moveWorkMachine(w.id, user("a"))).rejects.toMatchObject({ status: 403 });
  await moveWorkMachine(w.id, user("b"));
  expect([(await work()).session_machine_id, (await work()).other_session_machine_id]).toEqual(["mb", null]);
});

test("เครื่องเดิมถูกตัดสิทธิ์ เครื่องที่เปิดแชตอยู่รับต่อเอง", async () => {
  await ingest("p", "ma", [snap(true, 1)]);
  await sql("update machines set revoked_at=now() where id='ma'");
  await ingest("p", "mb", [snap(true, 2)]);
  expect((await work()).session_machine_id).toBe("mb");
});
