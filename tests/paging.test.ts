import { beforeEach, expect, test, vi } from "vitest";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({
  get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined,
  set: (name: string, value: string) => jar.set(name, value),
  delete: (name: string) => jar.delete(name),
})) }));

import { GET as getAudit } from "@/app/api/audit/route";
import { GET as getHistory } from "@/app/api/history/route";
import { GET as getUsers } from "@/app/api/users/route";
import { pageFrom, pageNumbers, pagesOf } from "@/lib/pages";
import { PHASES, STAGE_SLUGS } from "@/lib/stages";
import type { AccountItem, AuditPage, HistoryPage, Paged } from "@/lib/types";
import { startSession } from "@/server/auth";
import { sql } from "@/server/db";

const get = async <T>(fn: (r: Request, c: object) => Promise<Response>, url: string) => { const r = await fn(new Request(`http://localhost/api${url}`), {}); return { status: r.status, body: (await r.json()) as T }; };
const history = (q = "") => get<HistoryPage>(getHistory, `/history?${q}`);

beforeEach(async () => {
  jar.clear();
  await sql("truncate users, projects, machines, audit_log cascade");
  await sql("insert into users (id,username,name,password_hash,is_admin) values ('boss','boss','Boss','x',true),('out','out','Outsider','x',false)");
  await sql("insert into users (id,username,name,password_hash) select 'u'||i,'user'||i,'Person '||lpad(i::text,3,'0'),'x' from generate_series(1,60) i");
  await sql("insert into projects (id,name) values ('p','Payments'),('hidden','Secret')");
  await sql(`insert into members (project_id,user_id,roles,is_admin) values ('p','boss','["PO"]',true),('p','u7','["QA"]',false),('hidden','out','["PO"]',true)`);
  await sql(`insert into works (id,project_id,space,dir,data) values ('w','p','default','a','{"label":"Refund 100%_done"}'),('x','hidden','default','b','{"label":"Hidden work"}')`);
  await sql(`insert into gates (id,work_id,stage,gate_key,round,version,digest,docs,requirements,opened_at) values ('g','w','user-stories','k',1,1,'d','[]','[["PO"]]',now()),('h','x','user-stories','k',1,1,'d','[]','[["PO"]]',now())`);
  await sql(`insert into decisions (id,gate_id,user_id,user_name,kind,roles,note,digest,version) select 'd'||i,'g',case when i%2=0 then 'boss' else 'u7' end,case when i%2=0 then 'Boss' else 'Person 007' end,case when i%5=0 then 'change' else 'approve' end,'["PO"]','note '||i,'digest0',1 from generate_series(1,60) i order by i`);
  await sql(`insert into decisions (id,gate_id,user_id,user_name,kind,roles,digest,version) values ('dh','h','out','Outsider','approve','["PO"]','digest0',1)`);
  await startSession("boss");
});

test("ประวัติแบ่งหน้าไม่ซ้ำไม่ขาด ผู้ดูแลระบบเห็นทุกโปรเจกต์", async () => {
  const pages = await Promise.all([1, 2, 3, 4].map((n) => history(`page=${n}&size=25`)));
  expect(pages.map((p) => p.body.items.length)).toEqual([25, 25, 11, 0]);
  expect(new Set(pages.flatMap((p) => p.body.items.map((x) => x.serial))).size).toBe(61);
  expect(pages[0].body.total).toBe(61);
  expect(pages[0].body.people.map((x) => x.username)).toEqual(["boss", "out", "user7"]);
});

test("กรองประวัติรวมกันได้ และเครื่องหมายพิเศษไม่กลายเป็นตัวแทนทุกคำ", async () => {
  expect((await history("kind=change&person=boss")).body.total).toBe(6);
  expect((await history("project=hidden")).body.total).toBe(1);
  expect((await history("stage=code-generation")).body.total).toBe(0);
  expect((await history(`q=${encodeURIComponent("100%_DONE refund")}`)).body.total).toBe(60);
  expect((await history(`q=${encodeURIComponent("100%x")}`)).body.total).toBe(0);
  const all = (await history("size=1000")).body.items, rest = (await history(`size=1000&before=${all[9].serial}`)).body.items;
  expect(rest.map((x) => x.serial)).toEqual(all.slice(10).map((x) => x.serial));
});

test("ค่าหน้าที่ผิดถูกปฏิเสธ", async () => {
  for (const bad of ["page=0", "page=x", "size=1001", "size=1.5", "kind=maybe", "before=0", "from=nope"]) expect((await history(bad)).status, bad).toBe(400);
});

test("บัญชีแบ่งหน้าและค้นจากชื่อโปรเจกต์ได้", async () => {
  const users = (q: string) => get<Paged<AccountItem>>(getUsers, `/users?${q}`);
  const [a, b] = [(await users("page=1&size=25")).body, (await users("page=2&size=25")).body];
  expect([a.total, a.items.length, new Set([...a.items, ...b.items].map((u) => u.id)).size]).toEqual([62, 25, 50]);
  const found = (await users("q=payments%20person")).body;
  expect(found.items.map((u) => [u.id, u.projects.map((p) => p.name)])).toEqual([["u7", ["Payments"]]]);
});

test("บันทึกตรวจสอบไปหน้าที่ต้องการได้ และดาวน์โหลดแบบเลื่อนยังใช้ได้", async () => {
  await sql("insert into audit_log (actor_id,actor_name,topic,action) select 'u1','Person 001','login','login' from generate_series(1,120)");
  const log = async (q: string) => (await get<AuditPage>(getAudit, `/audit?topic=login&${q}`)).body;
  const p3 = await log("page=3&limit=50");
  expect([p3.total, p3.items.length]).toEqual([120, 20]);
  const first = await log("limit=100"), next = await log(`limit=100&before=${first.next}`);
  expect([first.items.length, next.items.length, next.next]).toEqual([100, 20, null]);
});

test("เลขหน้าที่แสดง", () => {
  expect(pageNumbers(1, 1)).toEqual([1]);
  expect(pageNumbers(5, 14)).toEqual([1, null, 4, 5, 6, null, 14]);
  expect(pageNumbers(4, 6)).toEqual([1, 2, 3, 4, 5, 6]);
  expect([pagesOf(0, 25), pagesOf(25, 25), pagesOf(26, 25)]).toEqual([1, 1, 2]);
  expect([pageFrom(null), pageFrom("-2"), pageFrom("abc"), pageFrom("12")]).toEqual([1, 1, 1, 12]);
});

test("ทุกขั้นอยู่ในช่วงงานเดียว", () => { expect(PHASES.flatMap(([, s]) => s)).toEqual(STAGE_SLUGS); });
