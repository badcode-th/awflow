import { beforeEach, expect, test, vi } from "vitest";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({
  get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined,
  set: (name: string, value: string) => jar.set(name, value),
  delete: (name: string) => jar.delete(name),
})) }));

import { GET as getAudit } from "@/app/api/audit/route";
import { matches, people, SHOWN, shortlist } from "@/lib/pick";
import { accountDetail } from "@/server/accounts";
import { startSession, type User } from "@/server/auth";
import { sql } from "@/server/db";
import { myDelegations } from "@/server/delegations";

const many = Array.from({ length: 1500 }, (_, i) => ({ id: `u${i}`, name: `คนที่ ${i}`, sub: `user${i}` }));

test("ค้นหาได้หลายคำ สลับลำดับ ไม่สนตัวพิมพ์ และค้นจากชื่อผู้ใช้ได้", () => {
  expect(matches("Payment Gateway ระบบชำระเงิน", "ชำระ payment")).toBe(true);
  expect(matches("Payment Gateway", "payment refund")).toBe(false);
  expect(matches("อะไรก็ได้", "  ")).toBe(true);
  expect(shortlist(many, "USER1499").items.map((x) => x.id)).toEqual(["u1499"]);
});

test("รายการยาวถูกจำกัด บอกจำนวนทั้งหมด และตัวที่เลือกอยู่ไม่หาย", () => {
  const { items, total } = shortlist(many, "", "u1200");
  expect([items.length, total, items[0].id]).toEqual([SHOWN, 1500, "u1200"]);
  expect(new Set(items.map((x) => x.id)).size).toBe(SHOWN);
  expect(shortlist(many, "", "u5").items[0].id).toBe("u0");
  expect(shortlist(many, "ไม่มีคนนี้", "u5")).toEqual({ items: [], total: 0 });
});

beforeEach(async () => {
  jar.clear();
  await sql("truncate users, projects, machines, audit_log cascade");
  await sql(`insert into users (id,username,name,password_hash,is_admin) values ('boss','boss','Boss','x',true),('a','somchai.a','สมชาย','x',false),('b','somchai.b','สมชาย','x',false)`);
  await sql("insert into projects (id,name) values ('p','Project')");
  await sql(`insert into members (project_id,user_id,roles,is_admin) values ('p','boss','["PO"]',true),('p','a','["QA"]',false),('p','b','["QA"]',false)`);
});

test("คนชื่อซ้ำกันแยกได้ด้วยชื่อผู้ใช้ และงานชี้ผู้ดูแลด้วยรหัส", async () => {
  const d = await myDelegations({ id: "boss" } as User);
  expect(people(d.projects[0].people).map((x) => x.sub).toSorted()).toEqual(["somchai.a", "somchai.b"]);
  await sql(`insert into works (id,project_id,space,dir,data,responsible_id) values ('w','p','default','r','{"label":"งาน","lifecycle":"active"}','b')`);
  const [w] = (await accountDetail("b"))!.openWorks;
  expect([w.responsible, w.responsibleId]).toEqual(["สมชาย", "b"]);
  expect(w.candidates.map((c) => c.username).toSorted()).toEqual(["boss", "somchai.a", "somchai.b"]);
});

test("ตัวกรองคนในบันทึกตรวจสอบมีชื่อผู้ใช้", async () => {
  await sql(`insert into audit_log (actor_id,actor_name,topic,action) values ('a','สมชาย','login','login'),('gone','คนเก่า','login','login')`);
  await startSession("boss");
  const r = await (await getAudit(new Request("http://localhost/api/audit"), {})).json();
  expect(r.actors).toEqual(expect.arrayContaining([{ id: "a", name: "สมชาย", username: "somchai.a" }, { id: "gone", name: "คนเก่า", username: null }]));
});
